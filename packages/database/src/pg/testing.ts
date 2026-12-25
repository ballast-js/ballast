import path from "node:path";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, type ClientConfig } from "pg";
import { PG_UTC_OPTIONS } from "./options.js";
import type { SchemaOf } from "../types.js";

export type PgTestDatabaseOptions<TSchema extends SchemaOf> = {
  /** The app's schema, as `import * as schema from "./schema"`. */
  schema: TSchema;
  /** Where the migration SQL lives. Defaults to `drizzle` under the current directory, drizzle-kit's default. */
  migrationsFolder?: string;
  /** Defaults to `snake_case`, which every Ballast app uses. */
  casing?: "snake_case" | "camelCase";
  /** Where to read the base database's URL from. Defaults to `process.env.TEST_DATABASE_URL`. */
  connectionString?: () => string | undefined;
  /** Extra `pg` client options for every connection, such as `ssl`. */
  clientConfig?: Omit<ClientConfig, "connectionString" | "options">;
};

export type PgTestDatabase<TSchema extends SchemaOf> = {
  /**
   * The test database, for tests to query and pass to code under test. A stable proxy, so it's safe to reference
   * before `setupDb()` has run (in `vi.mock` factories, say); using it before then throws.
   */
  db: NodePgDatabase<TSchema>;
  /** Call in `beforeAll`: connects to this worker's own database and opens the transaction every test in the file runs in. */
  setupDb: () => Promise<void>;
  /** Call in `afterAll`: discards everything the file's tests wrote and closes the connection. */
  teardownDb: () => Promise<void>;
  /** Call in `beforeEach`: starts the savepoint that isolates one test from the next. */
  resetDb: () => Promise<void>;
  /** Call in `afterEach`: rolls back everything the test wrote. */
  rollbackDb: () => Promise<void>;
  /**
   * Call in `beforeAll` (after `setupDb()`) in a test file whose code under test opens its own `db.transaction()`.
   * Without it, that call would not nest inside the file's outer transaction, and a test that reaches it would
   * silently commit and leak rows into every later test. See {@link createPgTestDatabase}.
   */
  stubDbTransactions: () => void;
};

const NOT_READY =
  "Test database not initialized; call setupDb() in beforeAll";

/**
 * A Postgres database for tests, built to let test files run in parallel against a real server.
 *
 * Tests that touch the database need a real Postgres (`TEST_DATABASE_URL`; any local install works, and CI provides
 * one). Each Vitest worker process gets its own database, named after the base database's with a `_worker_<id>` suffix,
 * created and migrated by the first test file the worker runs, so files don't collide on unique values. Within a
 * worker, every test file runs inside one transaction that is never committed, and each test runs inside a savepoint of
 * it, so nothing a test writes survives it.
 *
 * Call it once per app, in a module tests import:
 *
 * ```ts
 * export const { db, setupDb, teardownDb, resetDb, rollbackDb, stubDbTransactions } =
 *   createPgTestDatabase({ schema });
 * ```
 *
 * **The sharp edge:** a test file whose code under test calls `db.transaction()` must call `stubDbTransactions()`.
 * A real transaction can't nest inside the file's outer one, and without the stub it would commit the outer
 * transaction, so rows leak into later tests and the database must be dropped to recover.
 */
export function createPgTestDatabase<TSchema extends SchemaOf>(
  options: PgTestDatabaseOptions<TSchema>,
): PgTestDatabase<TSchema> {
  const {
    schema,
    casing = "snake_case",
    migrationsFolder = path.resolve(process.cwd(), "drizzle"),
    connectionString = () => process.env["TEST_DATABASE_URL"],
    clientConfig = {},
  } = options;

  const workerSuffix = process.env["VITEST_POOL_ID"] ?? "0";
  let workerDbReady = false;
  let testDb: NodePgDatabase<TSchema> | null = null;
  let client: Client | null = null;
  let stubbed = false;
  let stubDepth = 0;

  async function ensureWorkerDatabase(baseUrl: URL): Promise<URL> {
    const workerUrl = new URL(baseUrl);
    const dbName = `${baseUrl.pathname.slice(1)}_worker_${workerSuffix}`;
    workerUrl.pathname = `/${dbName}`;

    // CREATE DATABASE can't run inside a transaction, or from the database it creates, so the base database's
    // connection is borrowed to create the worker's.
    const admin = new Client({
      ...clientConfig,
      connectionString: baseUrl.toString(),
      ...PG_UTC_OPTIONS,
    });
    await admin.connect();
    try {
      const { rows } = await admin.query(
        "SELECT 1 FROM pg_database WHERE datname = $1",
        [dbName],
      );
      if (rows.length === 0) {
        // The name is built only from the base URL's own database name and a numeric worker id.
        await admin.query(`CREATE DATABASE "${dbName}"`);
      }
    } finally {
      await admin.end();
    }
    return workerUrl;
  }

  function connection(): Client {
    if (!client) throw new Error(NOT_READY);
    return client;
  }

  async function transactionStub<T>(
    callback: (tx: NodePgDatabase<TSchema>) => Promise<T>,
  ): Promise<T> {
    const pg = connection();
    const savepoint = `test_tx_stub_${stubDepth++}`;
    await pg.query(`SAVEPOINT ${savepoint}`);
    try {
      // Hand the callback the proxy, not the raw handle, so a transaction opened inside it is stubbed too.
      const result = await callback(db);
      await pg.query(`RELEASE SAVEPOINT ${savepoint}`);
      return result;
    } catch (error) {
      await pg.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
      throw error;
    } finally {
      stubDepth--;
    }
  }

  const db = new Proxy({} as NodePgDatabase<TSchema>, {
    get(_, prop) {
      // Libraries that inspect a handle eagerly at import time (better-auth's drizzle adapter reads `_` to build
      // its relation keys) must not hit the "not initialized" error before setupDb() has run.
      if (prop === "_") return undefined;
      if (!testDb) throw new Error(NOT_READY);
      if (stubbed && prop === "transaction") return transactionStub;
      return Reflect.get(testDb, prop);
    },
  });

  return {
    db,

    async setupDb() {
      const base = connectionString();
      if (!base) {
        throw new Error(
          "TEST_DATABASE_URL must point at a Postgres server to run the database tests",
        );
      }
      const workerUrl = await ensureWorkerDatabase(new URL(base));
      client = new Client({
        ...clientConfig,
        connectionString: workerUrl.toString(),
        ...PG_UTC_OPTIONS,
      });
      await client.connect();
      testDb = drizzle(client, { casing, schema });
      if (!workerDbReady) {
        await migrate(testDb, { migrationsFolder });
        workerDbReady = true;
      }
      // One dedicated Client rather than a Pool on purpose: BEGIN and SAVEPOINT only scope the queries that run on
      // the same connection, and a Pool may hand each query a different one.
      await client.query("BEGIN");
    },

    async teardownDb() {
      await client?.query("ROLLBACK");
      await client?.end();
      testDb = null;
      client = null;
      stubbed = false;
      stubDepth = 0;
    },

    async resetDb() {
      await connection().query("SAVEPOINT test_isolation");
    },

    async rollbackDb() {
      const pg = connection();
      await pg.query("ROLLBACK TO SAVEPOINT test_isolation");
      await pg.query("RELEASE SAVEPOINT test_isolation");
    },

    stubDbTransactions() {
      // Postgres's nestable transaction is the savepoint. An error inside the callback rolls back to it, as a real
      // transaction would; without that, a callback that's expected to fail (on a unique violation, say) would leave
      // the connection aborted for the rest of the test.
      if (!testDb || !client) throw new Error(NOT_READY);
      stubbed = true;
    },
  };
}
