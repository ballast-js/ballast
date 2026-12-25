import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createPgMigratorHandler, runBackfills, type Backfills } from "../src/pg/migrator.js";
import { migrationsFolder } from "./testDb.js";

describe("runBackfills", () => {
  it("runs them in order and returns each report", async () => {
    const order: string[] = [];
    const backfills: Backfills = [
      ["first", async () => (order.push("first"), { problems: [] })],
      ["second", async () => (order.push("second"), { problems: [] })],
    ];
    const results = await runBackfills(backfills);
    expect(order).toEqual(["first", "second"]);
    expect(results).toEqual({ first: { problems: [] }, second: { problems: [] } });
  });

  it("reports problems without stopping", async () => {
    const onProblems = vi.fn<(name: string, problems: string[]) => void>();
    const ran = vi.fn<() => void>();
    const results = await runBackfills(
      [
        ["partial", async () => ({ problems: ["record 7 had no owner"] })],
        ["after", async () => (ran(), { problems: [] })],
      ],
      { onProblems },
    );
    expect(onProblems).toHaveBeenCalledWith("partial", ["record 7 had no owner"]);
    expect(ran).toHaveBeenCalled();
    expect(results["partial"]).toEqual({ problems: ["record 7 had no owner"] });
  });

  it("reports a backfill that throws, records the error, and carries on", async () => {
    const onError = vi.fn<(name: string, error: unknown) => void>();
    const ran = vi.fn<() => void>();
    const results = await runBackfills(
      [
        ["broken", async () => { throw new Error("boom"); }],
        ["after", async () => (ran(), { problems: [] })],
      ],
      { onError },
    );
    expect(onError).toHaveBeenCalledWith("broken", expect.any(Error));
    expect(results["broken"]).toEqual({ error: "boom" });
    expect(ran).toHaveBeenCalled();
  });
});

describe("createPgMigratorHandler", () => {
  const base = new URL(process.env["TEST_DATABASE_URL"]!);
  const scratchName = `${base.pathname.slice(1)}_migrator_${process.env["VITEST_POOL_ID"] ?? "0"}`;
  const scratchUrl = new URL(base);
  scratchUrl.pathname = `/${scratchName}`;

  async function withAdmin<T>(fn: (c: Client) => Promise<T>): Promise<T> {
    const admin = new Client({ connectionString: base.toString() });
    await admin.connect();
    try {
      return await fn(admin);
    } finally {
      await admin.end();
    }
  }
  async function withScratch<T>(fn: (c: Client) => Promise<T>): Promise<T> {
    const c = new Client({ connectionString: scratchUrl.toString() });
    await c.connect();
    try {
      return await fn(c);
    } finally {
      await c.end();
    }
  }

  beforeAll(() => withAdmin(async (a) => {
    await a.query(`DROP DATABASE IF EXISTS "${scratchName}" WITH (FORCE)`);
    await a.query(`CREATE DATABASE "${scratchName}"`);
  }));
  afterAll(() => withAdmin((a) => a.query(`DROP DATABASE IF EXISTS "${scratchName}" WITH (FORCE)`)));
  beforeEach(() => withScratch((c) => c.query(`DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public`)));

  const poolConfig = () => ({ connectionString: scratchUrl.toString(), max: 1 });

  it("migrates, then runs backfills after the schema exists", async () => {
    const backfill = async () => {
      // Runs after the pool is closed, so it uses its own connection, as an app's backfill would use its own db.
      await withScratch((c) => c.query(`INSERT INTO widgets (name) VALUES ('backfilled') ON CONFLICT DO NOTHING`));
      return { problems: [] };
    };
    const handler = createPgMigratorHandler({ migrationsFolder, poolConfig, backfills: [["seed-widgets", backfill]] });
    const result = await handler();
    expect(result).toEqual({ success: true, backfills: { "seed-widgets": { problems: [] } } });
    const { rows } = await withScratch((c) => c.query(`SELECT name FROM widgets`));
    expect(rows).toEqual([{ name: "backfilled" }]);
  });

  it("is safe to run on every deploy", async () => {
    const handler = createPgMigratorHandler({ migrationsFolder, poolConfig });
    await handler();
    await expect(handler()).resolves.toMatchObject({ success: true });
  });

  it("fails, without running backfills, when the migration fails", async () => {
    const ran = vi.fn<() => Promise<{ problems: string[] }>>(async () => ({ problems: [] }));
    const handler = createPgMigratorHandler({
      migrationsFolder: "/nonexistent/drizzle",
      poolConfig,
      backfills: [["never", ran]],
    });
    await expect(handler()).rejects.toThrow("meta/_journal.json");
    expect(ran).not.toHaveBeenCalled();
  });

  it("doesn't fail the deploy when a backfill throws", async () => {
    const onError = vi.fn<(name: string, error: unknown) => void>();
    const handler = createPgMigratorHandler({
      migrationsFolder,
      poolConfig,
      onError,
      backfills: [["broken", async () => { throw new Error("nope"); }]],
    });
    await expect(handler()).resolves.toMatchObject({ success: true, backfills: { broken: { error: "nope" } } });
    expect(onError).toHaveBeenCalled();
  });

  it("migrates the database named by connectionString", async () => {
    await createPgMigratorHandler({ migrationsFolder, connectionString: () => scratchUrl.toString() })();
    const { rows } = await withScratch((c) => c.query(`SELECT name FROM widgets`));
    expect(rows).toEqual([]);
  });

  it("refuses an empty connectionString rather than using pg's defaults", async () => {
    await expect(createPgMigratorHandler({ migrationsFolder, connectionString: "" })()).rejects.toThrow(
      /connectionString is empty/,
    );
  });
});
