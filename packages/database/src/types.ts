/** The schema object a drizzle database is built from (`import * as schema from "./schema"`). */
export type SchemaOf = Record<string, unknown>;

/**
 * Any drizzle database handle: node-postgres, postgres-js, Neon, PGlite, or another dialect's. The types below are
 * generic over the handle an app already has, not over a schema or a driver, so they don't tie an app to one driver.
 */
export type AnyDatabase = {
  select: unknown;
  selectDistinct: unknown;
  query: unknown;
  $count: unknown;
  transaction: (...args: never[]) => unknown;
};

/** The callback `db.transaction` takes. */
type TransactionCallback<TDb extends AnyDatabase> = Extract<
  Parameters<TDb["transaction"]>[0],
  (...args: never[]) => unknown
>;

/**
 * The handle `db.transaction(async (tx) => ...)` passes to its callback. Derived from `transaction`'s own signature
 * rather than naming a driver class, so it keeps working if the driver changes.
 *
 * ```ts
 * export type Tx = BallastTx<Db>;
 * ```
 */
export type Tx<TDb extends AnyDatabase> = Parameters<
  TransactionCallback<TDb>
>[0];

/** Accepted by helpers that may run standalone or inside a caller's transaction. */
export type DbOrTx<TDb extends AnyDatabase> = TDb | Tx<TDb>;

/**
 * The read-only slice of a database handle. Request-handling code (route loaders and actions) gets this instead of the
 * full database, so a write has to go through a function that owns its invariants. A `Db` and a `Tx` both satisfy it
 * structurally, so read helpers can accept a `ReadDb` and still run inside a caller's transaction.
 *
 * ```ts
 * export type ReadDb = BallastReadDb<Db>;
 * ```
 */
export type ReadDb<TDb extends AnyDatabase> = Pick<
  TDb,
  "select" | "selectDistinct" | "query" | "$count"
>;
