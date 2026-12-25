import { afterAll, beforeEach } from "vitest";
import { createPgWorkClaims } from "../src/pg/claims.js";
import { describeWorkClaimsContract } from "./claimsContract.js";
import { db, emptyDb, pool } from "./db.js";
import { workClaims } from "./schema.js";

beforeEach(emptyDb);
afterAll(() => pool.end());

describeWorkClaimsContract({
  claims: createPgWorkClaims({ db, table: workClaims }),
  insert: (rows) => db.insert(workClaims).values([rows].flat()),
  rows: () => db.select().from(workClaims),
});
