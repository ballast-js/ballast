# @ballast-js/database

Postgres and Drizzle plumbing that three apps had each written by hand: a transactional test database, a deploy-time
migrator that runs data backfills, and a read-only database type and context.

Peer dependencies: `drizzle-orm` ^0.45, `pg` ^8. `react-router` is optional, needed only for `/react-router`.

**Which databases.** The test database and the migrator are Postgres with the node-postgres (`pg`) driver, which is
what every Ballast app uses today. The types are generic over the database handle, so they already work for any
Postgres driver (postgres-js, Neon, PGlite) and for other dialects. Support for another database would be added to
this package, not a separate one.

| Import | What it is |
| --- | --- |
| `@ballast-js/database` | `ReadDb`, `Tx` and `DbOrTx` types (each generic over your database handle) and `PG_UTC_OPTIONS` |
| `@ballast-js/database/testing` | `createTestDatabase`: a worker-per-database, transaction-per-file, savepoint-per-test harness |
| `@ballast-js/database/migrator` | `createMigratorHandler`: runs Drizzle migrations, then your backfills; `runBackfills` |
| `@ballast-js/database/sst` | `databaseMigratorInfra`, for `sst.config.ts`: the migrator function and its run on each deploy |
| `@ballast-js/database/react-router` | `createReadDbContext`: the context routes read a `ReadDb` from |

## Test database

```ts
// test/db.ts
import { createTestDatabase } from "@ballast-js/database/testing";
import * as schema from "~/db/schema";

export const { db, setupDb, teardownDb, resetDb, rollbackDb, stubDbTransactions } =
  createTestDatabase({ schema });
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
import { createMigratorHandler } from "@ballast-js/database/migrator";
import { backfills } from "~/lib/backfills";

export const handler = createMigratorHandler({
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

## Deploying the migrator with SST

```ts
// inside run() in sst.config.ts
const { databaseMigratorInfra } = await import("@ballast-js/database/sst");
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
