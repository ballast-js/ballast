import { createClient, type Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { SchemaOf } from "../types.js";

export type LibsqlTestDatabaseOptions<TSchema extends SchemaOf> = {
  /** The app's schema, as `import * as schema from "./schema"`. */
  schema: TSchema;
  /** Where the migration SQL lives. Defaults to `drizzle` under the current directory. */
  migrationsFolder?: string;
  /** Defaults to `snake_case`, which every Ballast app uses. */
  casing?: "snake_case" | "camelCase";
};

export type LibsqlTestDatabase<TSchema extends SchemaOf> = {
  /** The test database. A stable proxy, so it's safe to reference before `setupDb()` has run. */
  db: LibSQLDatabase<TSchema>;
  /** Call in `beforeAll`: makes and migrates this file's database */
  setupDb: () => Promise<void>;
  /** Call in `afterAll`: deletes it */
  teardownDb: () => Promise<void>;
  /** Call in `beforeEach`: remembers what's in the database */
  resetDb: () => Promise<void>;
  /** Call in `afterEach`: puts back what `resetDb` remembered */
  rollbackDb: () => Promise<void>;
};

const NOT_READY = "Test database not initialized; call setupDb() in beforeAll";

/**
 * A SQLite database for tests, needing no server: `createPgTestDatabase`'s counterpart. Each test file gets a database in
 * a temporary file, so files can run in parallel. Tests are isolated by copying the file back, so code under test can
 * open transactions of its own. Fetch `db`'s query builders after `resetDb()`, not before: each test has a new
 * connection.
 */
export function createLibsqlTestDatabase<TSchema extends SchemaOf>({
  schema,
  casing = "snake_case",
  migrationsFolder = path.resolve(process.cwd(), "drizzle"),
}: LibsqlTestDatabaseOptions<TSchema>): LibsqlTestDatabase<TSchema> {
  let directory: string | undefined;
  let client: Client | undefined;
  let testDb: LibSQLDatabase<TSchema> | undefined;

  const file = (name: string) => {
    if (!directory) throw new Error(NOT_READY);
    return path.join(directory, name);
  };
  function open() {
    client = createClient({ url: `file:${file("test.db")}` });
    testDb = drizzle(client, { casing, schema });
    return testDb;
  }
  function close() {
    client?.close();
    client = undefined;
    testDb = undefined;
  }
  /** Copies the database while nothing has it open */
  function copy(from: string, to: string) {
    close();
    copyFileSync(file(from), file(to));
    open();
  }

  const db = new Proxy({} as LibSQLDatabase<TSchema>, {
    get(_, prop) {
      // Libraries that inspect a handle at import time read `_` before setupDb() has run
      if (prop === "_" && !testDb) return undefined;
      if (!testDb) throw new Error(NOT_READY);
      return Reflect.get(testDb, prop);
    },
  });

  return {
    db,
    async setupDb() {
      directory = mkdtempSync(path.join(tmpdir(), "ballast-test-db-"));
      await migrate(open(), { migrationsFolder });
    },
    async teardownDb() {
      close();
      if (directory) rmSync(directory, { recursive: true, force: true });
      directory = undefined;
    },
    async resetDb() {
      copy("test.db", "snapshot.db");
    },
    async rollbackDb() {
      copy("snapshot.db", "test.db");
    },
  };
}
