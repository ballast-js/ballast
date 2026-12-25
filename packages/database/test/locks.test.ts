import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, expectTypeOf, it } from "vitest";
import { lockPgAdvisory, withPgAdvisoryLock } from "../src/index.js";
import type { DbOrTx } from "../src/types.js";

// Locks only contend between sessions, so these use their own pool of real connections rather than the single
// connection and stubbed transactions of the test database harness. They write nothing.
const pool = new Pool({ connectionString: process.env["TEST_DATABASE_URL"], max: 4 });
const db = drizzle({ client: pool });
type Db = typeof db;

/** Whether another session could take `key` right now. */
async function isFree(key: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const { rows } = await tx.execute(sql`select pg_try_advisory_xact_lock(hashtextextended(${key}, 0)) as free`);
    return rows[0]?.["free"] === true;
  });
}

describe("advisory locks", () => {
  beforeAll(async () => {
    await pool.query("select 1");
  });
  afterAll(() => pool.end());

  it("returns what the callback returns, holding the lock only until then", async () => {
    const result = await withPgAdvisoryLock(db, "list:1", async () => {
      expect(await isFree("list:1")).toBe(false);
      expect(await isFree("list:2")).toBe(true);
      return "done";
    });
    expect(result).toBe("done");
    expect(await isFree("list:1")).toBe(true);
  });

  it("releases the lock when the callback throws", async () => {
    await expect(
      withPgAdvisoryLock(db, "list:1", async () => {
        throw new Error("no");
      }),
    ).rejects.toThrow("no");
    expect(await isFree("list:1")).toBe(true);
  });

  it("makes a second holder of the same key wait", async () => {
    const order: string[] = [];
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    let locked!: () => void;
    const firstHasLock = new Promise<void>((resolve) => (locked = resolve));

    const first = withPgAdvisoryLock(db, "list:1", async () => {
      locked();
      await released;
      order.push("first");
    });
    await firstHasLock;
    const second = withPgAdvisoryLock(db, "list:1", async () => {
      order.push("second");
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(order).toEqual([]);

    release();
    await Promise.all([first, second]);
    expect(order).toEqual(["first", "second"]);
  });

  it("holds a lock taken in a nested transaction until the outer one ends", async () => {
    await db.transaction(async (tx) => {
      await withPgAdvisoryLock(tx, "list:1", async () => {});
      expect(await isFree("list:1")).toBe(false);
    });
    expect(await isFree("list:1")).toBe(true);
  });

  it("accepts a database or a transaction, but locks only in a transaction", () => {
    const either = db as DbOrTx<Db>;
    expectTypeOf(() => withPgAdvisoryLock(either, "k", async () => 1)).returns.resolves.toEqualTypeOf<number>();
    expectTypeOf(() => withPgAdvisoryLock(db, "k", async (tx) => tx.rollback)).toBeFunction();
    // @ts-expect-error a lock taken outside a transaction is released at once
    expectTypeOf(() => lockPgAdvisory(db, "k")).toBeFunction();
  });
});
