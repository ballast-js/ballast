import { createClient } from "@libsql/client";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createLibsqlWorkClaims, libsqlWorkClaimsTable } from "../src/libsql/claims.js";
import { describeWorkTrackerContract } from "../src/testing.js";
import { describeWorkClaimsContract } from "./claimsContract.js";

const workClaims = libsqlWorkClaimsTable();
const directory = mkdtempSync(path.join(tmpdir(), "ballast-claims-"));
const client = createClient({ url: `file:${directory}/test.db` });
const db = drizzle({ client, casing: "snake_case" });
const claims = createLibsqlWorkClaims({ db, table: workClaims });

beforeAll(async () => {
  await db.run(sql`create table work_claims (
    id integer primary key autoincrement,
    scope text not null,
    key text not null,
    claimed_at integer not null,
    lease_until integer,
    completed_at integer,
    attempts integer not null default 1,
    unique (scope, key)
  )`);
});
beforeEach(async () => {
  await db.delete(workClaims);
});
afterAll(() => {
  client.close();
  rmSync(directory, { recursive: true, force: true });
});

describeWorkClaimsContract({
  claims,
  insert: (rows) => db.insert(workClaims).values([rows].flat()),
  rows: () => db.select().from(workClaims),
});

let items: number[] = [];
describeWorkTrackerContract("claimsTracker", {
  exclusive: true,
  now: new Date("2026-06-13T12:00:00Z"),
  seed: async (count) => {
    items = Array.from({ length: count }, (_, i) => i + 1);
  },
  tracker: () =>
    claims.claimsTracker({ scope: "contract", items, keyOf: (item) => `unit:${item}`, leaseMs: 30 * 60 * 1000 }),
  idOf: String,
  finish: async () => {},
});

describe("claims in a transaction", () => {
  it("are undone with it", async () => {
    const now = new Date("2026-06-13T12:00:00Z");
    await expect(
      db.transaction(async (tx) => {
        await claims.claimWork("scope", ["a"], { now, leaseMs: null }, tx);
        throw new Error("no");
      }),
    ).rejects.toThrow("no");
    expect(await db.select().from(workClaims)).toEqual([]);
  });

  it("waits for one that is writing", async () => {
    const now = new Date("2026-06-13T12:00:00Z");
    let release = () => {};
    let started = () => {};
    const holding = new Promise<void>((resolve) => (started = resolve));
    const transaction = db.transaction(async (tx) => {
      await claims.claimWork("scope", ["held"], { now, leaseMs: null }, tx);
      started();
      await new Promise<void>((resolve) => (release = resolve));
    });
    await holding;

    const claimed = claims.claimWork("scope", ["waiting"], { now, leaseMs: null });
    setTimeout(() => release(), 50);

    expect(await claimed).toEqual(["waiting"]);
    await transaction;
  });
});
