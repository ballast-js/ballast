# @ballast-js/database

Database and Drizzle plumbing that apps had each written by hand: a test database, a deploy-time migrator that runs data
backfills, a read-only database type and context, and advisory locks.

Peer dependencies: `drizzle-orm` ^0.45, and the driver for your database: `pg` ^8 for Postgres, or `@libsql/client` for
SQLite. `react-router` is optional, needed only for `/react-router`.

**Which databases.** Postgres, with the node-postgres (`pg`) driver, and [SQLite through libSQL](#sqlite-with-libsql),
which is newer: there are no advisory locks, and the pg-boss queue needs Postgres. The types are generic over the database handle, so they work for any
Drizzle database.

**Names.** What works with one database says which: `pgDatabase()` or `libsqlDatabase()`, and imports under `/pg/` or
`/libsql/`. Imports with neither work with both.

| Import | What it is |
| --- | --- |
| `@ballast-js/database` | `ReadDb`, `Tx` and `DbOrTx` types (each generic over your database handle), `PG_UTC_OPTIONS`, and `withPgAdvisoryLock` and `lockPgAdvisory` |
| `@ballast-js/database/pg/pool` | `createPgPool`: a `pg` pool with settings that suit Lambda |
| `@ballast-js/database/pg/testing` | `createPgTestDatabase`: a worker-per-database, transaction-per-file, savepoint-per-test harness |
| `@ballast-js/database/pg/migrator` | `createPgMigratorHandler`: runs Drizzle migrations, then your backfills; `runBackfills` |
| `@ballast-js/database/plugin` | `pgDatabase()` or `libsqlDatabase()`, for `ballast.config.ts`: query tracing, and the migrator on every deploy |
| `@ballast-js/database/libsql/testing` | `createLibsqlTestDatabase`, for SQLite |
| `@ballast-js/database/libsql/migrator` | `createLibsqlMigratorHandler`, for SQLite |
| `@ballast-js/database/react-router` | `createReadDbContext`: the context routes read a `ReadDb` from |

`@ballast-js/database/pg/node` is what a [container build](../app/README.md#running-in-a-container) uses: the migrator, and the lock that stops two workers running a sweep at once.

## Connection pool

```ts
// db/index.ts
import { createPgPool } from "@ballast-js/database/pg/pool";
import { drizzle } from "drizzle-orm/node-postgres";

export const db = drizzle({ client: createPgPool({ connectionString: env.DATABASE_URL }), schema });
```

It takes any `pg` `PoolConfig`, and these are its defaults:

- `max: 3`, since every Lambda execution environment holds its own pool
- `idleTimeoutMillis` of 5 minutes, so that a warm environment reuses its connections
- `allowExitOnIdle`, so that those idle connections don't keep a process running that has otherwise finished, such as a web server after `SIGTERM`
- sessions in UTC (`PG_UTC_OPTIONS`). `options` of your own are added after it
- a listener for the pool's `error` event, so that a dropped idle connection doesn't crash the process. It logs, or calls your `onError`

A setting in the connection string, such as `?options=` or `?sslmode=`, wins over the one passed, as `pg` does it.

If you trace queries, list the [`pgDatabase()` plugin](#tracing-queries), which builds `pg` into the server bundle.

## Advisory locks

For a change that reads before it writes, where two running at once would read the same thing: appending to an ordered
list, or claiming the last spot.

```ts
import { lockPgAdvisory, withPgAdvisoryLock } from "@ballast-js/database";

await withPgAdvisoryLock(db, `project_files:${projectId}`, async (tx) => {
  // read the highest position, insert one more
});

// or, inside a transaction you already have
await lockPgAdvisory(tx, `tier_capacity:${eventId}:${tierId}`);
```

The lock lasts until the transaction ends, so inside a larger one it is held until that commits. It only excludes code
that asks for the same key, and every user of the database shares the keys, so name what each one is for.

## Test database

```ts
// test/db.ts
import { createPgTestDatabase } from "@ballast-js/database/pg/testing";
import * as schema from "~/db/schema";

export const { db, setupDb, teardownDb, resetDb, rollbackDb, stubDbTransactions } =
  createPgTestDatabase({ schema });
```

In a test file: `beforeAll(setupDb)`, `afterAll(teardownDb)`, `beforeEach(resetDb)`, `afterEach(rollbackDb)`.
Set `TEST_DATABASE_URL` to any local or CI Postgres; each Vitest worker makes its own `<name>_worker_<id>` database.

**Call `stubDbTransactions()` in any test file whose code under test calls `db.transaction()`.** Without it the call
commits the file's outer transaction, rows leak into later tests, and the worker databases must be dropped to recover.

Options: `migrationsFolder` (default `./drizzle`), `casing` (default `snake_case`), `connectionString` (default
`process.env.TEST_DATABASE_URL`; use it to read a `.env` file), `clientConfig` (extra `pg` options).

## Migrator

```ts
// app/handlers/migrate.ts: the Lambda handler
import { createPgMigratorHandler } from "@ballast-js/database/pg/migrator";
import { backfills } from "~/lib/backfills";
import { env } from "~/lib/env";

export const handler = createPgMigratorHandler({
  connectionString: env.DATABASE_URL, // or `poolConfig`, for TLS settings and the like
  backfills,
  onProblems: (name, problems) => Sentry.captureMessage(`Backfill ${name}: ${problems.length} problem(s)`),
  onError: (name, error) => Sentry.captureException(error, { tags: { backfill: name } }),
});
```

The migration runs first and its failure throws, so the deploy that invoked it fails. Backfills then run in order;
a backfill that throws, or reports problems, goes to the hooks and does not fail the deploy. Backfills must be
idempotent, since they run on every deploy. Copy the repo's `drizzle/` folder next to the handler in your deploy
config (or pass `migrationsFolder`). To add TLS settings, pass `poolConfig` and keep `PG_UTC_OPTIONS` in it.

This package does not create the Lambda or its invocation. That wiring differs per app (environment, permissions,
providers, CA handling) and belongs in your `sst.config.ts`.

## Deploying the migrator

In an app with a `ballast.config.ts`, the `pgDatabase()` plugin does this: you write no handler.

```ts
pgDatabase({ migrator: true }) // connects to the DATABASE_URL setting as it is
pgDatabase({ migrator: { poolConfig: "./app/lib/poolConfig", backfills: "./app/lib/backfills" } })
```

`appInfra` creates the migrator, and the web app and everything else that runs app code waits for it. The handler it
generates reads `DATABASE_URL` from the linked secret (or the environment). `poolConfig` is a module whose default
export takes that URL and returns the pool's settings, and `backfills` one whose default export is the list. Backfill
problems are logged, and reported to the error tracker when a plugin such as `sentry()` provides one. What the migrator
needs beyond other functions goes in `appInfra`'s `pluginOptions: { database: { function: { ... } } }`.

Without the plugin, with `databaseMigratorInfra` from [`@ballast-js/app`](../app/README.md):

```ts
// inside run() in sst.config.ts
const { databaseMigratorInfra } = await import("@ballast-js/app/sst");
const migrator = databaseMigratorInfra({
  handler: "app/handlers/migrate.handler",
  runtime: "nodejs22.x",
  environment,
});

new sst.aws.React("App", { environment }, { dependsOn: [migrator.invocation] });
```

It names the resources `MigratorFn` and `MigratorInvocation`, gives the function 10 minutes, bundles the `drizzle`
folder and runs the migrator on every deploy. **Give everything that runs the new code the same `dependsOn`**: the web
app, queue consumers and scheduled jobs. Otherwise it can start before the schema has changed.

## SQLite with libSQL

[libSQL](https://docs.turso.tech/libsql) reaches SQLite in a local file, or hosted, as on Turso. Add `@libsql/client` to
the app's `dependencies`, and list `libsqlDatabase()` in place of `pgDatabase()`:

```ts
// ballast.config.ts
import { libsqlDatabase } from "@ballast-js/database/plugin";

export default defineBallast({ manifest, plugins: [libsqlDatabase({ migrator: true })] });
```

- **It connects to `DATABASE_URL`**, with `DATABASE_AUTH_TOKEN` when there is one. A `clientConfig` module, whose default
  export takes both and returns the client's settings, replaces that.
- **A file only works in a container**, on a disk that outlasts it and that the web server and worker share. On Lambda,
  the database has to be a hosted one. The Lambda path and Turso haven't been tried against the real services.
- **There's no lock** for the worker's sweeps, so run one worker.
- **With a file, a write can find the database busy.** While a transaction is open, another write in the same process
  fails at once with `SQLITE_BUSY`, and a busy timeout doesn't help, as waiting inside the driver blocks the transaction
  it waits for. Ballast's own writes retry. For yours, wrap the statement or the whole transaction:
  `retryWhileBusy(() => db.insert(...))`, from `@ballast-js/database/libsql/busy`.
- **Plain remote connections only.** Embedded replicas, which can be out of date, are the app's to handle.

The app makes its own client, with `drizzle-orm/libsql`. `queueAfterCommit`, mail, auth, errors, and jobs and sweeps on
SQS work as they are. The pg-boss queue needs Postgres.

For tests, `createLibsqlTestDatabase` needs no server:

```ts
import { createLibsqlTestDatabase } from "@ballast-js/database/libsql/testing";
import * as schema from "~/db/schema";

export const { db, setupDb, teardownDb, resetDb, rollbackDb } = createLibsqlTestDatabase({ schema });
```

Call them as for [the Postgres one](#test-database). Each test file has a database of its own, and each test's writes are
undone by copying the file back, so there's no need to stub transactions.

## Read-only database

```ts
// db/index.ts
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { DbOrTx as BallastDbOrTx, ReadDb as BallastReadDb, Tx as BallastTx } from "@ballast-js/database";

export type Db = NodePgDatabase<typeof schema>;
export type Tx = BallastTx<Db>;
export type DbOrTx = BallastDbOrTx<Db>;
export type ReadDb = BallastReadDb<Db>;

// contexts.ts
import { createReadDbContext } from "@ballast-js/database/react-router";
export const readDbContext = createReadDbContext<ReadDb>(db);
```

The type stops a write at compile time only if routes cannot import `db` directly; add a lint rule that bans it.

## Tracing queries

An error tracker that instruments your code while it's built (such as `sentryReactRouter`) only reaches code that goes
through the build. `pg` is only imported by `drizzle-orm/node-postgres`, which Vite otherwise leaves external, so
requests get spans and the queries under them don't. If your app uses [`@ballast-js/app`](../app/README.md), add the
`pgDatabase()` plugin to its [Ballast config](../app/README.md#the-ballast-config):

```ts
// ballast.config.ts
import { pgDatabase } from "@ballast-js/database/plugin";

export default defineBallast({ manifest, plugins: [pgDatabase()] });
```
