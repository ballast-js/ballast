# @ballast-js/database

## 0.11.4

### Patch Changes

- Updated dependencies []:
  - @ballast-js/config@0.11.4
  - @ballast-js/core@0.11.4

## 0.11.3

### Patch Changes

- Updated dependencies []:
  - @ballast-js/config@0.11.3
  - @ballast-js/core@0.11.3

## 0.11.2

### Patch Changes

- Updated dependencies []:
  - @ballast-js/config@0.11.2
  - @ballast-js/core@0.11.2

## 0.11.1

### Patch Changes

- Updated dependencies []:
  - @ballast-js/config@0.11.1
  - @ballast-js/core@0.11.1

## 0.11.0

### Minor Changes

- [#114](https://github.com/ballast-js/ballast/pull/114) [`11cbbb3`](https://github.com/ballast-js/ballast/commit/11cbbb3a3b43841f5842dac048bf7b5f572e6ad7) - **Breaking:** what assumes SQS, SES or SST now says so.

  | Before                                                                       | After                                                             |
  | ---------------------------------------------------------------------------- | ----------------------------------------------------------------- |
  | `jobs()`                                                                     | `sqsJobs()`                                                       |
  | `@ballast-js/jobs/runtime`                                                   | `@ballast-js/jobs/sqs-runtime`                                    |
  | `JobsDeployOptions`                                                          | `SqsJobsDeployOptions`                                            |
  | `mail()`                                                                     | `sesMail()`                                                       |
  | `appInfra`, `AppInfraOptions`                                                | `sstAppInfra`, `SstAppInfraOptions`                               |
  | `jobsQueueInfra`, `sweepsInfra`, `databaseMigratorInfra`                     | `sstSqsQueueInfra`, `sstSweepsInfra`, `sstMigratorInfra`          |
  | `@ballast-js/config/console`, `openConsole`                                  | `@ballast-js/config/sst-console`, `openSstConsole`                |
  | `configInfra`, `DeployValues`, `LinkedSecret`                                | `sstConfigInfra`, `SstDeployValues`, `SstLinkedSecret`            |
  | `@ballast-js/database/pg/lambda`, `/libsql/lambda`, `createDeployedMigrator` | `@ballast-js/database/pg/sst`, `/libsql/sst`, `createSstMigrator` |

  For plugin authors: a plugin's `infra` is now `sstInfra`, and the types for it start with `Sst`, such as `SstAppInfraTransforms`.

  **What's deployed doesn't change.** The plugins keep their names (`jobs`, `mail`), so `pluginOptions` is as before, and so are the resources' names and the `JOBS_QUEUE_URL` variable.

- [#110](https://github.com/ballast-js/ballast/pull/110) [`a5fd007`](https://github.com/ballast-js/ballast/commit/a5fd00776593f3b6598aa228ce73cd0155a80905) - **Breaking:** what only works with Postgres now says so. The names change and nothing else does: no migration is needed.

  | Before                                                           | After                                                                   |
  | ---------------------------------------------------------------- | ----------------------------------------------------------------------- |
  | `database()`                                                     | `pgDatabase()`                                                          |
  | `@ballast-js/database/pool`, `createPool`                        | `@ballast-js/database/pg/pool`, `createPgPool`                          |
  | `@ballast-js/database/testing`, `createTestDatabase`             | `@ballast-js/database/pg/testing`, `createPgTestDatabase`               |
  | `@ballast-js/database/migrator`, `createMigratorHandler`         | `@ballast-js/database/pg/migrator`, `createPgMigratorHandler`           |
  | `@ballast-js/database/lambda`, `/node`                           | `@ballast-js/database/pg/lambda`, `/pg/node`                            |
  | `withAdvisoryLock`, `lockAdvisory`                               | `withPgAdvisoryLock`, `lockPgAdvisory`                                  |
  | `@ballast-js/jobs/claims`, `workClaimsTable`, `createWorkClaims` | `@ballast-js/jobs/pg/claims`, `pgWorkClaimsTable`, `createPgWorkClaims` |
  | `@ballast-js/attachments/drizzle`, `attachmentTables`            | `@ballast-js/attachments/pg/drizzle`, `pgAttachmentTables`              |
  | `@ballast-js/attachments/server`, `createAttachments`            | `@ballast-js/attachments/pg/server`, `createPgAttachments`              |
  | `@ballast-js/attachments/images`, `createImageVariants`          | `@ballast-js/attachments/pg/images`, `createPgImageVariants`            |

  Their types are renamed to match, such as `AttachmentTables` to `PgAttachmentTables`, and `Db` to `PgDb`. Run `appInfra` or the container build again, so that the generated files import the new paths.

### Patch Changes

- [#110](https://github.com/ballast-js/ballast/pull/110) [`52f3e96`](https://github.com/ballast-js/ballast/commit/52f3e964a97463e739eb390253af827425bc3d44) - SQLite, through libSQL: `libsqlDatabase()` in place of `database()` migrates it on every deploy, and `createLibsqlTestDatabase` gives tests one without a server. `pg` is now an optional peer dependency of `@ballast-js/database`.

  `queueAfterCommit` now accepts a SQLite database, which it failed to type-check before.

- [#113](https://github.com/ballast-js/ballast/pull/113) [`27db8ef`](https://github.com/ballast-js/ballast/commit/27db8ef0648745280ee4c70405a247fc2e312edd) - Attachments on SQLite, through libSQL: `@ballast-js/attachments/libsql/drizzle`, `/libsql/server` and `/libsql/images`, alongside the `pg/` ones.

  `retryWhileBusy` from `@ballast-js/database/libsql/busy` retries a write that finds a SQLite database busy, as Ballast's own now do.

- Updated dependencies [[`11cbbb3`](https://github.com/ballast-js/ballast/commit/11cbbb3a3b43841f5842dac048bf7b5f572e6ad7), [`27db8ef`](https://github.com/ballast-js/ballast/commit/27db8ef0648745280ee4c70405a247fc2e312edd)]:
  - @ballast-js/config@0.11.0
  - @ballast-js/core@0.11.0

## 0.10.4

### Patch Changes

- Updated dependencies [[`27511db`](https://github.com/ballast-js/ballast/commit/27511dbc66a654a4251637d66b58e603a8b06c02)]:
  - @ballast-js/core@0.10.4
  - @ballast-js/config@0.10.4

## 0.10.3

### Patch Changes

- Updated dependencies []:
  - @ballast-js/config@0.10.3
  - @ballast-js/core@0.10.3

## 0.10.2

### Patch Changes

- [#95](https://github.com/ballast-js/ballast/pull/95) [`c86a01f`](https://github.com/ballast-js/ballast/commit/c86a01f4ebd51d43f4420e1b1c974c1d436e2ebf) - `createPool` now sets `allowExitOnIdle`, so idle connections no longer keep a process running, such as a web server in a container after `SIGTERM`. Pass `allowExitOnIdle: false` for the old behavior. The container docs also say to size the pool for a single process.
- Updated dependencies [[`58f2ffa`](https://github.com/ballast-js/ballast/commit/58f2ffade949ce929a72ac1f4cfeaa00607885ca)]:
  - @ballast-js/config@0.10.2
  - @ballast-js/core@0.10.2

## 0.10.1

### Patch Changes

- Updated dependencies [[`fc80f42`](https://github.com/ballast-js/ballast/commit/fc80f42f5485674176eb2cdcea85294b0ca0afdd)]:
  - @ballast-js/config@0.10.1
  - @ballast-js/core@0.10.1

## 0.10.0

### Minor Changes

- [#84](https://github.com/ballast-js/ballast/pull/84) [`6a695c5`](https://github.com/ballast-js/ballast/commit/6a695c50de30aa6d129640ee6efddc68046a9510) - An app can now run as plain Node processes in a container. `ballast-container build` writes a release entry, which runs
  the migrator, and a worker entry, which consumes jobs from SQS and runs sweeps, from the same Ballast config as
  `appInfra` uses. See `@ballast-js/app`'s README.

  - `createSqsWorker`, from `@ballast-js/jobs/sqs-worker`, is an SQS consumer that fetches its own messages.
  - `@ballast-js/database/node` has the migrator and a lock for a Node process, with secrets from the environment.

  **Breaking:** `jobs()`'s options are now ones that mean the same wherever it's deployed. It refuses the old ones, so that
  a queue isn't replaced by leaving its name behind:

  | Before                             | Now                                                          |
  | ---------------------------------- | ------------------------------------------------------------ |
  | `jobs({ consumerTimeoutMinutes })` | `jobs({ timeoutMinutes })`                                   |
  | `jobs({ name })`                   | `appInfra`'s `pluginOptions: { jobs: { name } }`             |
  | `jobs({ maximumConcurrency })`     | `appInfra`'s `pluginOptions: { jobs: { maximumConsumers } }` |

  `jobs({ concurrency })` is new: the most jobs each consumer runs at once.

- [#83](https://github.com/ballast-js/ballast/pull/83) [`cf20e1d`](https://github.com/ballast-js/ballast/commit/cf20e1d20bb055677a8e4afaae5fff954e5a874a) - Plugins now say what they need as plain data, and `appInfra` decides how to provide it. What's deployed is unchanged, so
  an app that uses `appInfra` with Ballast's plugins has nothing to do.

  **Breaking:**

  - `jobsQueueInfra`, `sweepsInfra` and `databaseMigratorInfra` are now imported from `@ballast-js/app/sst`, not
    `@ballast-js/jobs/sst` or `@ballast-js/database/sst`, which are gone.
  - A plugin's `resources`, and the `InfraResource` types in `@ballast-js/core/sst`, are replaced by `needs`, which is
    internal for now.
  - The plugins' own modules `jobs/resources`, `jobs/sweeps-resources`, `database/resources` and `attachments/sst` are gone.

### Patch Changes

- [#77](https://github.com/ballast-js/ballast/pull/77) [`472cd45`](https://github.com/ballast-js/ballast/commit/472cd452c4569e70d6b0a200d9696fb1c080b446) - `loadEnv` no longer needs `sst`: where secrets come from is an adapter, and SST's is in `@ballast-js/config/sst-secrets`.

  **Breaking:** `loadEnv`, from both `/env` and `/react-router`, now requires `secrets`. If you deploy with SST, pass its
  adapter:

  ```ts
  import { sstSecrets } from "@ballast-js/config/sst-secrets";

  export const env = loadEnv(manifest, { secrets: sstSecrets });
  ```

  To read secrets from `process.env` alone, pass `envSecrets`, from `@ballast-js/config/env`. `null` is for an app with no
  secrets: any the manifest declares are left unset. The second argument is now this options object, so if
  you passed an environment to read, pass it as `source` in it.

- Updated dependencies [[`472cd45`](https://github.com/ballast-js/ballast/commit/472cd452c4569e70d6b0a200d9696fb1c080b446), [`6a695c5`](https://github.com/ballast-js/ballast/commit/6a695c50de30aa6d129640ee6efddc68046a9510), [`cf20e1d`](https://github.com/ballast-js/ballast/commit/cf20e1d20bb055677a8e4afaae5fff954e5a874a), [`f3ef364`](https://github.com/ballast-js/ballast/commit/f3ef3642db7e8338a08d0037d578879350ff8eae)]:
  - @ballast-js/config@0.10.0
  - @ballast-js/core@0.10.0

## 0.9.0

### Patch Changes

- [#58](https://github.com/ballast-js/ballast/pull/58) [`904e554`](https://github.com/ballast-js/ballast/commit/904e55466af907565d912a0f5a1daa6c2f5dfd1c) - New `createPool` in `@ballast-js/database/pool`: a `pg` pool with defaults that suit Lambda (`max: 3`, a 5-minute idle timeout, UTC sessions and an `error` listener), all of which can be overridden. The `database()` plugin now also bundles `@ballast-js/database` into the server build, so that the pool's queries are traced.
- Updated dependencies [[`3109656`](https://github.com/ballast-js/ballast/commit/31096561c04f66eeb215bc6135c5e6b70b7e1027), [`dca70fd`](https://github.com/ballast-js/ballast/commit/dca70fd1f87a1b3532af4c2ed33ffba35c9046d4)]:
  - @ballast-js/core@0.9.0
  - @ballast-js/config@0.9.0

## 0.8.1

### Patch Changes

- Updated dependencies []:
  - @ballast-js/config@0.8.1
  - @ballast-js/core@0.8.1

## 0.8.0

### Patch Changes

- Updated dependencies [[`49917db`](https://github.com/ballast-js/ballast/commit/49917db25c4e2c1311975cffb5cb3b29adad8061)]:
  - @ballast-js/config@0.8.0
  - @ballast-js/core@0.8.0

## 0.7.0

### Minor Changes

- [#38](https://github.com/ballast-js/ballast/pull/38) [`66a7d88`](https://github.com/ballast-js/ballast/commit/66a7d88ecb2a974f9b8e82f798bc825e44ae0bb1) - Add a plugin system for Ballast apps, configured in `ballast.config.ts`, and use it to move all Sentry-specific code into the errors package.

  **Breaking changes**

  - `@ballast-js/app`: `appServer`, `appClient` and `appInfra` no longer take a `sentry` option, and `appServer` no longer takes `handleRequest`. They take `transforms` instead, which are functions that adjust what the app builds. Sentry now comes from the `sentry()` plugin.
  - `@ballast-js/app`: `@ballast-js/errors` is no longer an optional peer dependency, as `appServer` always needs it.
  - `@ballast-js/app`: `appVite` is renamed to `ballast`, and it no longer bundles `drizzle-orm` by itself. Apps that use drizzle need the `database()` plugin, or database queries silently stop showing up as spans in Sentry.
  - `@ballast-js/app`: `appInfra` no longer takes `mail`. Apps that send through SES need the `mail()` plugin, from `@ballast-js/mail/plugin`, or their functions lose permission to send.
  - `@ballast-js/app`: `appInfra` no longer takes `images`. Apps that make image variants need the `images()` plugin, from `@ballast-js/attachments/plugin`, or `sharp` isn't installed where they're made.
  - `@ballast-js/app`: `appInfra` no longer takes `jobs`, or returns `jobs` and `jobsConsumer`. Apps with background jobs need the `jobs()` plugin, from `@ballast-js/jobs/plugin`, which also generates the consumer's handler; what it creates is in `resources.jobs`.
  - `@ballast-js/app`: `appInfra` no longer takes or returns `sweeps`. Apps with sweeps need the `sweeps()` plugin, also from `@ballast-js/jobs/plugin`. `@ballast-js/app` no longer depends on `@ballast-js/jobs`, so apps need it in their own `package.json`.

  - `@ballast-js/app`: `appInfra` no longer takes or returns `migrator`. Apps need `database({ migrator: ... })`, which generates the handler; what it creates is in `resources.database`. `@ballast-js/app` no longer depends on `@ballast-js/database`, so apps need it in their own `package.json`.

  `appInfra` throws if it's still passed `migrator`, `mail`, `images`, `jobs` or `sweeps`, since SST doesn't type-check `sst.config.ts`.

  **Upgrading**

  Add a `ballast.config.ts`:

  ```ts
  import { defineBallast } from "@ballast-js/app/config";
  import { images } from "@ballast-js/attachments/plugin";
  import { database } from "@ballast-js/database/plugin";
  import { sentry } from "@ballast-js/errors/sentry/plugin";
  import { jobs } from "@ballast-js/jobs/plugin";
  import { mail } from "@ballast-js/mail/plugin";
  import { manifest } from "./app/config/manifest";

  export default defineBallast({
    manifest,
    plugins: [
      database({ migrator: true }),
      jobs({ queue: "./app/jobs" }),
      mail(),
      images(),
      sentry({
        client: "./app/sentry.client",
        server: "./app/sentry.server",
        lambda: "./app/sentry.lambda",
        browserDsn: "SENTRY_DSN",
      }),
    ],
  });
  ```

  Then:

  - Move the options `appClient` and `appServer` had under `sentry` into the default exports of `app/sentry.client.ts` and `app/sentry.server.ts`.
  - In the entry files, `import transforms from "virtual:ballast/client"` (or `server`), and call `appClient({ transforms })` and `appServer({ errors, transforms })`.
  - Add `@ballast-js/app/virtual` to `types` in `tsconfig.json`.
  - In `vite.config.ts`, replace `appVite()` with `ballast()`.
  - Add `ballast.config.ts` to `include` in `tsconfig.json`. It's loaded at deploy time, without the app's environment or `tsconfig.json`'s path aliases, so what it imports (the manifest, sweep schedules) can't rely on either.
  - In `sst.config.ts`, pass `appInfra` `config` in place of `manifest` and `sentry`, and remove `mail`, `images` and `jobs`. A jobs `alarmTopicArn` or `function` moves to `pluginOptions: { jobs: { ... } }`. List only the plugins for what your app uses. `browserDsn` is now the name of a setting, not its value.

  For background jobs:

  - Delete the jobs handler. `jobs()` takes `queue`, a module exporting `jobs` with every job registered.
  - Have the queue's `onError` call `errors.report`, in place of any reporter the old handler set. Without this, job failures are only logged.
  - Move the handler's Sentry setup into `app/sentry.lambda.ts`, which exports `{ sdk, init, errors }`.
  - Update tests that used the old handler's reporter.

  For the migrator:

  - Delete the migrate handler. `appInfra` generates one that connects to the `DATABASE_URL` setting. TLS settings and the like move to a module for `migrator.poolConfig`, whose default export takes the URL and returns the pool's settings. Backfills move to `migrator.backfills`, a module whose default export is the list.
  - Backfill problems and failures are reported through the `lambda` Sentry setup, so hooks that only did that can go.
  - A migrator's `function` args move to `pluginOptions: { database: { function: { ... } } }`, and `migrationsFolder` to the plugin's options.

  For scheduled sweeps:

  - Add `sweeps({ schedules: SWEEPS, handlerDir: "app/handlers" })`, importing `SWEEPS` into `ballast.config.ts`.
  - Take Sentry out of the sweep files (such as a `withSentry` wrapper): the generated handlers do that, and errors would be reported twice.

  A custom `handleRequest` becomes a plugin with an `appServer` transform that returns the server with your own `handleRequest`, listed before `sentry()`.

  **New**

  - `@ballast-js/core` is a new package for the types and helpers the other packages share.

### Patch Changes

- Updated dependencies [[`5738e1c`](https://github.com/ballast-js/ballast/commit/5738e1c6f6a4d4b390f0cfdd712df4c6fb04a3c1), [`66a7d88`](https://github.com/ballast-js/ballast/commit/66a7d88ecb2a974f9b8e82f798bc825e44ae0bb1)]:
  - @ballast-js/core@0.7.0
  - @ballast-js/config@0.7.0

## 0.6.1

No changes in this release.

## 0.6.0

No changes in this release.

## 0.5.3

No changes in this release.

## 0.5.2

No changes in this release.

## 0.5.1

No changes in this release.

## 0.5.0

No changes in this release.

## 0.4.3

No changes in this release.

## 0.4.2

No changes in this release.

## 0.4.1

No changes in this release.

## 0.4.0

### Minor Changes

- [#12](https://github.com/ballast-js/ballast/pull/12) [`0ed5b7e`](https://github.com/ballast-js/ballast/commit/0ed5b7e7a688cf675386b1c87b0a5c23659d7b25) - **Breaking:** `createMigratorHandler` no longer reads `process.env.DATABASE_URL`. Pass `connectionString` (or
  `poolConfig`, as before): `createMigratorHandler({ connectionString: env.DATABASE_URL })`.

## 0.3.1

### Patch Changes

- [#10](https://github.com/ballast-js/ballast/pull/10) [`be0e4c0`](https://github.com/ballast-js/ballast/commit/be0e4c052350c1bf8a1137f92d14d79b4c85448a) - The packages now share one version number and are released together.

## 0.2.0

### Minor Changes

- [`67bc0eb`](https://github.com/ballast-js/ballast/commit/67bc0eb68f9cdd55815c9f373f2e54994d001e28) - Add `withAdvisoryLock` and `lockAdvisory`, for serializing changes that read before they write with a Postgres advisory lock on a named key.
