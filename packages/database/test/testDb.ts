import path from "node:path";
import { createPgTestDatabase } from "../src/pg/testing.js";
import * as schema from "./fixtures/schema.js";

export const migrationsFolder = path.resolve(import.meta.dirname, "fixtures/drizzle");

export const { db, setupDb, teardownDb, resetDb, rollbackDb, stubDbTransactions } =
  createPgTestDatabase({ schema, migrationsFolder });
