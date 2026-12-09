import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import { describe, expectTypeOf, it } from "vitest";
import type { DbOrTx, ReadDb, Tx } from "../src/index.js";
import type * as schema from "./fixtures/schema.js";

type Db = NodePgDatabase<typeof schema>;

describe("types", () => {
  it("lets a Db and a Tx both be passed where a ReadDb is wanted", () => {
    expectTypeOf<Db>().toExtend<ReadDb<Db>>();
    expectTypeOf<Tx<Db>>().toExtend<ReadDb<Db>>();
  });

  it("keeps writes off a ReadDb", () => {
    expectTypeOf<ReadDb<Db>>().not.toHaveProperty("insert");
    expectTypeOf<ReadDb<Db>>().not.toHaveProperty("update");
    expectTypeOf<ReadDb<Db>>().not.toHaveProperty("delete");
    expectTypeOf<ReadDb<Db>>().not.toHaveProperty("transaction");
  });

  it("accepts either a Db or a Tx as DbOrTx", () => {
    expectTypeOf<Db>().toExtend<DbOrTx<Db>>();
    expectTypeOf<Tx<Db>>().toExtend<DbOrTx<Db>>();
  });

  it("derives a real transaction handle, not unknown or any", () => {
    expectTypeOf<Tx<Db>>().not.toBeUnknown();
    expectTypeOf<Tx<Db>>().not.toBeAny();
    expectTypeOf<Tx<Db>>().not.toBeNever();
    expectTypeOf<Tx<Db>>().toHaveProperty("rollback");
  });

  it("works for a Postgres handle from any driver", () => {
    type AnyPgDb = PgDatabase<PgQueryResultHKT, typeof schema>;
    expectTypeOf<AnyPgDb>().toExtend<ReadDb<AnyPgDb>>();
    expectTypeOf<Tx<AnyPgDb>>().toExtend<ReadDb<AnyPgDb>>();
    expectTypeOf<ReadDb<AnyPgDb>>().not.toHaveProperty("insert");
  });

  it("works for another dialect's handle", () => {
    type SqliteDb = BaseSQLiteDatabase<"async", unknown, Record<string, never>>;
    expectTypeOf<SqliteDb>().toExtend<ReadDb<SqliteDb>>();
    expectTypeOf<Tx<SqliteDb>>().toExtend<ReadDb<SqliteDb>>();
    expectTypeOf<Tx<SqliteDb>>().not.toBeNever();
    expectTypeOf<Tx<SqliteDb>>().toHaveProperty("rollback");
    expectTypeOf<ReadDb<SqliteDb>>().not.toHaveProperty("insert");
  });
});
