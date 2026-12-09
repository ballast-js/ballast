import type { NodePgDatabase } from "drizzle-orm/node-postgres";

/** The schema object a drizzle database is built from (`import * as schema from "./schema"`). */
export type SchemaOf = Record<string, unknown>;

/**
 * The handle `db.transaction(async (tx) => ...)` passes to its callback. Derived from `transaction`'s own signature
 * rather than naming a driver class, so it keeps working if the driver changes.
 */
export type Tx<TSchema extends SchemaOf> = Parameters<
  Parameters<NodePgDatabase<TSchema>["transaction"]>[0]
>[0];

/** Accepted by helpers that may run standalone or inside a caller's transaction. */
export type DbOrTx<TSchema extends SchemaOf> =
  | NodePgDatabase<TSchema>
  | Tx<TSchema>;

/**
 * The read-only slice of a database handle. Request-handling code (route loaders and actions) gets this instead of the
 * full database, so a write has to go through a function that owns its invariants. A `Db` and a `Tx` both satisfy it
 * structurally, so read helpers can accept a `ReadDb` and still run inside a caller's transaction.
 */
export type ReadDb<TSchema extends SchemaOf> = Pick<
  NodePgDatabase<TSchema>,
  "select" | "selectDistinct" | "query" | "$count"
>;
