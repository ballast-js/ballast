import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { describe, expectTypeOf, it } from "vitest";
import type { DbOrTx, ReadDb, Tx } from "../src/index.js";
import type * as schema from "./fixtures/schema.js";

type Db = NodePgDatabase<typeof schema>;

describe("types", () => {
  it("lets a Db and a Tx both be passed where a ReadDb is wanted", () => {
    expectTypeOf<Db>().toExtend<ReadDb<typeof schema>>();
    expectTypeOf<Tx<typeof schema>>().toExtend<ReadDb<typeof schema>>();
  });

  it("keeps writes off a ReadDb", () => {
    expectTypeOf<ReadDb<typeof schema>>().not.toHaveProperty("insert");
    expectTypeOf<ReadDb<typeof schema>>().not.toHaveProperty("update");
    expectTypeOf<ReadDb<typeof schema>>().not.toHaveProperty("delete");
    expectTypeOf<ReadDb<typeof schema>>().not.toHaveProperty("transaction");
  });

  it("accepts either a Db or a Tx as DbOrTx", () => {
    expectTypeOf<Db>().toExtend<DbOrTx<typeof schema>>();
    expectTypeOf<Tx<typeof schema>>().toExtend<DbOrTx<typeof schema>>();
  });
});
