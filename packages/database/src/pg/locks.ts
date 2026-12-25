import { sql, type SQL } from "drizzle-orm";

/** What it takes to run the lock statement: any drizzle Postgres handle. */
type Executor = { execute: (query: SQL) => PromiseLike<unknown> };

/** A transaction handle. Only those have `rollback`, so passing the database itself is a type error. */
type Transaction = Executor & { rollback: () => never };

/**
 * Takes a Postgres advisory lock on `key` inside a transaction you already have. Anyone else asking for the same key
 * waits until that transaction commits or rolls back, which also releases the lock.
 *
 * It takes a transaction, not the database, because a lock taken outside one is released as soon as it is taken.
 *
 * Advisory locks only exclude code that asks for the same key; nothing stops a write that skips the lock. Every user of
 * the database shares the keys, so say what a key is for: `tier_capacity:12:3`, not `12:3`.
 */
export async function lockPgAdvisory(tx: Transaction, key: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
}

/**
 * Runs `fn` in a transaction that holds the advisory lock on `key`. Use it when a change reads before it writes, and two
 * running at once would read the same thing: appending to an ordered list, or claiming the last spot.
 *
 * Given a transaction, this nests inside it, and the lock is held until the outer transaction ends, not just until `fn`
 * returns.
 *
 * ```ts
 * await withPgAdvisoryLock(db, `project_files:${projectId}`, async (tx) => {
 *   // read the highest position, insert one more
 * });
 * ```
 */
export async function withPgAdvisoryLock<TTx extends Transaction, T>(
  dbOrTx: { transaction: <R>(callback: (tx: TTx) => Promise<R>) => Promise<R> },
  key: string,
  fn: (tx: TTx) => Promise<T>,
): Promise<T> {
  return dbOrTx.transaction(async (tx) => {
    await lockPgAdvisory(tx, key);
    return fn(tx);
  });
}
