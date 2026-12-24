import { createClient } from "@libsql/client";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { createJobQueue } from "../src/index.js";

const directory = mkdtempSync(path.join(tmpdir(), "ballast-jobs-"));
const client = createClient({ url: `file:${directory}/test.db` });
const db = drizzle({ client });

afterAll(() => {
  client.close();
  rmSync(directory, { recursive: true, force: true });
});

describe("queueAfterCommit on a SQLite database", () => {
  it("sends the job once the transaction has committed, and not if it rolls back", async () => {
    await db.run(sql`create table signups (name text)`);
    const sent: unknown[] = [];
    const jobs = createJobQueue({
      producer: () => ({ perform: async ({ payload }) => void sent.push(payload) }),
      context: () => ({}),
    });
    const welcome = jobs.defineJob({ name: "welcome", handler: async (payload: { name: string }) => void payload });

    await jobs.queueAfterCommit(db, async (tx, enqueue) => {
      await tx.run(sql`insert into signups values ('Ada')`);
      await enqueue(welcome, { name: "Ada" });
      expect(sent).toEqual([]);
    });
    await expect(
      jobs.queueAfterCommit(db, async (tx, enqueue) => {
        await tx.run(sql`insert into signups values ('Bo')`);
        await enqueue(welcome, { name: "Bo" });
        throw new Error("no");
      }),
    ).rejects.toThrow("no");

    expect(sent).toEqual([{ name: "Ada" }]);
    expect(await db.all(sql`select name from signups`)).toEqual([{ name: "Ada" }]);
  });
});
