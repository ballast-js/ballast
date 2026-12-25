import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPgTestDatabase } from "../src/pg/testing.js";
import { db, migrationsFolder, resetDb, rollbackDb, setupDb, stubDbTransactions, teardownDb } from "./testDb.js";
import { widgets } from "./fixtures/schema.js";

const count = async () => (await db.select().from(widgets)).length;

describe("createPgTestDatabase", () => {
  beforeAll(async () => {
    await setupDb();
    stubDbTransactions();
  });
  afterAll(teardownDb);
  beforeEach(resetDb);
  afterEach(rollbackDb);

  it("runs against this worker's own database", async () => {
    const { rows } = await db.execute(sql`select current_database() as name`);
    expect(rows[0]?.["name"]).toMatch(/_worker_\w+$/);
  });

  it("runs in a UTC session", async () => {
    const { rows } = await db.execute(sql`show timezone`);
    expect(rows[0]?.["TimeZone"]).toBe("UTC");
  });

  it("migrates the schema", async () => {
    await db.insert(widgets).values({ name: "a" });
    expect(await count()).toBe(1);
  });

  it("keeps one test's writes out of the next (write)", async () => {
    await db.insert(widgets).values({ name: "leaky" });
    expect(await count()).toBe(1);
  });

  it("keeps one test's writes out of the next (read)", async () => {
    expect(await count()).toBe(0);
  });

  describe("with stubbed transactions", () => {
    it("runs the callback and keeps its writes visible to the test", async () => {
      const result = await db.transaction(async (tx) => {
        await tx.insert(widgets).values({ name: "in-tx" });
        return "done";
      });
      expect(result).toBe("done");
      expect(await count()).toBe(1);
    });

    it("rolls back to its savepoint when the callback throws, and the connection stays usable", async () => {
      await db.insert(widgets).values({ name: "dup" });
      await expect(
        db.transaction(async (tx) => {
          await tx.insert(widgets).values({ name: "kept-out" });
          await tx.insert(widgets).values({ name: "dup" }); // unique violation
        }),
      ).rejects.toThrow("Failed query");
      // The failed transaction's own insert is gone, the earlier one survives, and queries still work.
      const names = (await db.select().from(widgets)).map((w) => w.name);
      expect(names).toEqual(["dup"]);
    });

    it("stubs transactions nested inside a transaction", async () => {
      await db.transaction(async (outer) => {
        await outer.insert(widgets).values({ name: "outer" });
        await expect(
          outer.transaction(async (inner) => {
            await inner.insert(widgets).values({ name: "inner" });
            throw new Error("abort inner");
          }),
        ).rejects.toThrow("abort inner");
      });
      const names = (await db.select().from(widgets)).map((w) => w.name);
      expect(names).toEqual(["outer"]);
    });

    it("discards a stubbed transaction's committed-looking writes at the end of the test (write)", async () => {
      await db.transaction(async (tx) => {
        await tx.insert(widgets).values({ name: "committed-looking" });
      });
      expect(await db.select().from(widgets).where(eq(widgets.name, "committed-looking"))).toHaveLength(1);
    });

    it("discards a stubbed transaction's committed-looking writes at the end of the test (read)", async () => {
      expect(await count()).toBe(0);
    });
  });
});

describe("before setupDb", () => {
  it("throws a clear error when the database is used too early", () => {
    const fresh = createPgTestDatabase({ schema: { widgets }, migrationsFolder });
    expect(() => fresh.db.select).toThrow(/call setupDb\(\) in beforeAll/);
    expect(() => fresh.stubDbTransactions()).toThrow(/call setupDb\(\) in beforeAll/);
  });

  it("answers the `_` probe that eager library setup makes", () => {
    const fresh = createPgTestDatabase({ schema: { widgets }, migrationsFolder });
    expect(Reflect.get(fresh.db, "_")).toBeUndefined();
  });

  it("explains a missing TEST_DATABASE_URL", async () => {
    const fresh = createPgTestDatabase({ schema: { widgets }, migrationsFolder, connectionString: () => undefined });
    await expect(fresh.setupDb()).rejects.toThrow(/TEST_DATABASE_URL/);
  });
});
