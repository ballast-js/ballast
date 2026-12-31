# @ballast-js/app

## 0.11.4

### Patch Changes

- Updated dependencies [[`09f2e7c`](https://github.com/ballast-js/ballast/commit/09f2e7c384c2906e2da2f8ff4e3ae65a6354a4e2), [`40615d2`](https://github.com/ballast-js/ballast/commit/40615d22f435a16ac350892dbe0ee19ae805bbeb)]:
  - @ballast-js/errors@0.11.4
  - @ballast-js/config@0.11.4
  - @ballast-js/core@0.11.4

## 0.11.3

### Patch Changes

- [#126](https://github.com/ballast-js/ballast/pull/126) [`abfc236`](https://github.com/ballast-js/ballast/commit/abfc236d3e77166ade51adfd394ad511fbb2c2ef) - `sstAppInfra` no longer puts its functions on `nodejs22.x`, which AWS Lambda deprecates in 2027. It takes a `runtime` for every function, and each function's options can give their own. Without one, SST's default applies, so upgrading can change the runtime your functions run on.
- Updated dependencies []:
  - @ballast-js/config@0.11.3
  - @ballast-js/core@0.11.3
  - @ballast-js/errors@0.11.3

## 0.11.2

### Patch Changes

- Updated dependencies []:
  - @ballast-js/config@0.11.2
  - @ballast-js/core@0.11.2
  - @ballast-js/errors@0.11.2

## 0.11.1

### Patch Changes

- Updated dependencies []:
  - @ballast-js/config@0.11.1
  - @ballast-js/core@0.11.1
  - @ballast-js/errors@0.11.1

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

### Patch Changes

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

- Updated dependencies [[`11cbbb3`](https://github.com/ballast-js/ballast/commit/11cbbb3a3b43841f5842dac048bf7b5f572e6ad7), [`27db8ef`](https://github.com/ballast-js/ballast/commit/27db8ef0648745280ee4c70405a247fc2e312edd)]:
  - @ballast-js/config@0.11.0
  - @ballast-js/core@0.11.0
  - @ballast-js/errors@0.11.0

## 0.10.4

### Patch Changes

- [#104](https://github.com/ballast-js/ballast/pull/104) [`27511db`](https://github.com/ballast-js/ballast/commit/27511dbc66a654a4251637d66b58e603a8b06c02) - Jobs can be kept in Postgres, by pg-boss, for an app that runs in a container: list `pgBossJobs()` in place of `jobs()`, and no SQS queue is needed. The container's release step creates the queue, and its worker runs the jobs. `appInfra` refuses it, as Lambda can't run the worker.

  `jobs.queueAfterCommit(db, fn)` runs a transaction and queues jobs only if it commits: as part of the transaction with pg-boss, and right after it otherwise.

- Updated dependencies [[`27511db`](https://github.com/ballast-js/ballast/commit/27511dbc66a654a4251637d66b58e603a8b06c02)]:
  - @ballast-js/core@0.10.4
  - @ballast-js/config@0.10.4
  - @ballast-js/errors@0.10.4

## 0.10.3

### Patch Changes

- [#101](https://github.com/ballast-js/ballast/pull/101) [`fb460d1`](https://github.com/ballast-js/ballast/commit/fb460d1bdf4cb51a7856957ed45dd02e0503252e) - A container's release step and worker no longer crash when the `sentry()` plugin's `lambda` file uses `@sentry/aws-serverless`: that SDK's handler wrapper is now only used in Lambda.
- Updated dependencies [[`fb460d1`](https://github.com/ballast-js/ballast/commit/fb460d1bdf4cb51a7856957ed45dd02e0503252e)]:
  - @ballast-js/errors@0.10.3
  - @ballast-js/config@0.10.3
  - @ballast-js/core@0.10.3

## 0.10.2

### Patch Changes

- [#95](https://github.com/ballast-js/ballast/pull/95) [`c86a01f`](https://github.com/ballast-js/ballast/commit/c86a01f4ebd51d43f4420e1b1c974c1d436e2ebf) - `createPool` now sets `allowExitOnIdle`, so idle connections no longer keep a process running, such as a web server in a container after `SIGTERM`. Pass `allowExitOnIdle: false` for the old behavior. The container docs also say to size the pool for a single process.

- [#99](https://github.com/ballast-js/ballast/pull/99) [`58f2ffa`](https://github.com/ballast-js/ballast/commit/58f2ffade949ce929a72ac1f4cfeaa00607885ca) - With `NODE_ENV=production`, `envSecrets` now fails at startup without a secret that a deploy requires, including one marked `optionalLocally()`, as `sstSecrets` does in Lambda. `sstSecrets` now does the same outside Lambda, for an app that also runs in a container. Mark a secret `optional()` if a production app can run without it.

- [#98](https://github.com/ballast-js/ballast/pull/98) [`7735dcc`](https://github.com/ballast-js/ballast/commit/7735dccb399b76ba5b2069352f9710338486bffc) - The example Dockerfile for running in a container leaves development dependencies out of the final image.
- Updated dependencies [[`58f2ffa`](https://github.com/ballast-js/ballast/commit/58f2ffade949ce929a72ac1f4cfeaa00607885ca)]:
  - @ballast-js/config@0.10.2
  - @ballast-js/core@0.10.2
  - @ballast-js/errors@0.10.2

## 0.10.1

### Patch Changes

- [#91](https://github.com/ballast-js/ballast/pull/91) [`fc80f42`](https://github.com/ballast-js/ballast/commit/fc80f42f5485674176eb2cdcea85294b0ca0afdd) - `sst.config.ts` type-checks each of `appInfra`'s and `configInfra`'s `values` against its setting's schema, so a value outside a `z.enum` fails `tsc`. SST outputs are accepted as before. A plain `string` is no longer accepted for a setting with a narrower type, even if it always holds a valid value: narrow the variable's type if `tsc` reports one.

- [#89](https://github.com/ballast-js/ballast/pull/89) [`c183bd9`](https://github.com/ballast-js/ballast/commit/c183bd916bdba72bfde14e779eb20c38afad1c82) - Document how to type-check an app's `sst.config.ts`.
- Updated dependencies [[`fc80f42`](https://github.com/ballast-js/ballast/commit/fc80f42f5485674176eb2cdcea85294b0ca0afdd)]:
  - @ballast-js/config@0.10.1
  - @ballast-js/core@0.10.1
  - @ballast-js/errors@0.10.1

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

- [#78](https://github.com/ballast-js/ballast/pull/78) [`f3ef364`](https://github.com/ballast-js/ballast/commit/f3ef3642db7e8338a08d0037d578879350ff8eae) - **Breaking:** the sending side of a queue is now called a producer, to pair with its consumer. Rename `JobAdapter` to
  `JobProducer`, `asyncAdapter`, `testAdapter` and `sqsAdapter` to `asyncProducer`, `testProducer` and `sqsProducer`,
  `SqsAdapterOptions` to `SqsProducerOptions`, and `createJobQueue`'s `adapter` option to `producer`.

  **Breaking:** the `jobs()` plugin now provides the producer, and no longer sets `JOB_ADAPTER`. Remove `JOB_ADAPTER` from
  your manifest, `.env` files and test setup, and leave `producer` out of `createJobQueue`. Then import `virtual:ballast/server` in `entry.server.tsx`. Without the plugin, or in functions and scripts of
  your own, keep passing `producer`.

  A queue backend is now defined: `JobBackend`, a `JobProducer` and a consumer that runs what it sent, which can be given
  its messages or be a `JobWorker` that fetches them. `sqsBackend` in `@ballast-js/jobs/sqs` is the SQS one.

  A plugin can now declare settings, so `JOBS_QUEUE_URL` can come out of your manifest too, unless your own code reads it.

### Patch Changes

- Updated dependencies [[`472cd45`](https://github.com/ballast-js/ballast/commit/472cd452c4569e70d6b0a200d9696fb1c080b446), [`6a695c5`](https://github.com/ballast-js/ballast/commit/6a695c50de30aa6d129640ee6efddc68046a9510), [`cf20e1d`](https://github.com/ballast-js/ballast/commit/cf20e1d20bb055677a8e4afaae5fff954e5a874a), [`f3ef364`](https://github.com/ballast-js/ballast/commit/f3ef3642db7e8338a08d0037d578879350ff8eae)]:
  - @ballast-js/config@0.10.0
  - @ballast-js/core@0.10.0
  - @ballast-js/errors@0.10.0

## 0.9.0

### Minor Changes

- [#56](https://github.com/ballast-js/ballast/pull/56) [`959cedf`](https://github.com/ballast-js/ballast/commit/959cedf150ae8a62560b466a23949eac750f8345) - `appInfra` now answers 404 at CloudFront to any path with a dot-file or dot-folder, such as `/.env` or `/.git/config`, except under `/.well-known/`. If your app serves such a path, set `web.blockDotPaths: false`. Sites served through a `Router` are unchanged.

### Patch Changes

- [#60](https://github.com/ballast-js/ballast/pull/60) [`3109656`](https://github.com/ballast-js/ballast/commit/31096561c04f66eeb215bc6135c5e6b70b7e1027) - A `web.concurrency` connection budget now covers the whole app: `databaseConnections` is what all its functions may hold, and the web function gets what the jobs consumer and sweeps leave. With `jobs()`, a budget needs its `maximumConcurrency`.

- [#61](https://github.com/ballast-js/ballast/pull/61) [`ba08441`](https://github.com/ballast-js/ballast/commit/ba08441ff05b2969225650e94e6d1d3d4fe7107a) - The README now lists the permissions a deploy role needs for each feature, and says how to check that a setting was applied after a failed deploy.

- [#62](https://github.com/ballast-js/ballast/pull/62) [`dca70fd`](https://github.com/ballast-js/ballast/commit/dca70fd1f87a1b3532af4c2ed33ffba35c9046d4) - Plugins can add middleware to the root route. `ballast()` generates `virtual:ballast/middleware`, the plugins' middleware in the order they're listed, for the root route to spread into its `middleware` export.

- [#59](https://github.com/ballast-js/ballast/pull/59) [`fe8258c`](https://github.com/ballast-js/ballast/commit/fe8258ca67c2ecf85328fd24c67c3634314c0c9c) - New `web.concurrency` option on `appInfra`: the web function's reserved concurrency, as a number or worked out from `{ databaseConnections, poolSize }`. There is still no limit by default, but a deploy now warns when none is set. `web.concurrency: false` says none is meant.
- Updated dependencies [[`3109656`](https://github.com/ballast-js/ballast/commit/31096561c04f66eeb215bc6135c5e6b70b7e1027), [`dca70fd`](https://github.com/ballast-js/ballast/commit/dca70fd1f87a1b3532af4c2ed33ffba35c9046d4)]:
  - @ballast-js/core@0.9.0
  - @ballast-js/config@0.9.0
  - @ballast-js/errors@0.9.0

## 0.8.1

### Patch Changes

- Updated dependencies [[`8859b1a`](https://github.com/ballast-js/ballast/commit/8859b1aab8ac7eecc1b66cbe15ebda925f9855b1)]:
  - @ballast-js/errors@0.8.1
  - @ballast-js/config@0.8.1
  - @ballast-js/core@0.8.1

## 0.8.0

### Minor Changes

- [#44](https://github.com/ballast-js/ballast/pull/44) [`49917db`](https://github.com/ballast-js/ballast/commit/49917db25c4e2c1311975cffb5cb3b29adad8061) - A secret can take its value from somewhere other than `sst secret set`: name it in `values` (for `appInfra` or `configInfra`), and it's linked from there under the same name. The app reads it as before.

### Patch Changes

- Updated dependencies [[`49917db`](https://github.com/ballast-js/ballast/commit/49917db25c4e2c1311975cffb5cb3b29adad8061)]:
  - @ballast-js/config@0.8.0
  - @ballast-js/core@0.8.0
  - @ballast-js/errors@0.8.0

## 0.7.0

### Minor Changes

- [#39](https://github.com/ballast-js/ballast/pull/39) [`5738e1c`](https://github.com/ballast-js/ballast/commit/5738e1c6f6a4d4b390f0cfdd712df4c6fb04a3c1) - Attachments can define the image resizing job itself. Give `createAttachments` your job queue and work claims, and it queues the job on each attach, so the app needs no job of its own:

  ```ts
  export const files = createAttachments({
    db,
    tables,
    definitions,
    store,
    variants: { queue: jobs, claims: workClaims },
  });
  ```

  Name that module in `images({ attachments: "./app/lib/attachments.server" })`, so that the jobs consumer imports it. A plugin can do the same for its own jobs with `jobModules`.

  Apps that move to it delete their variants job and `onAttached` hook. The job keeps the name `generateBlobVariants`, so an app whose job had that name doesn't lose messages that are queued during the deploy.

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

- [#43](https://github.com/ballast-js/ballast/pull/43) [`b144b26`](https://github.com/ballast-js/ballast/commit/b144b265a357011ff5f9723917faaafaa8aad4f7) - `appInfra` loads plugins' modules with the app's own Vite. Under `sst deploy` or `sst diff` it could pick up the older Vite SST keeps in `.sst/platform`, and fail with `createRunnableDevEnvironment is not a function`.

- [#43](https://github.com/ballast-js/ballast/pull/43) [`b144b26`](https://github.com/ballast-js/ballast/commit/b144b265a357011ff5f9723917faaafaa8aad4f7) - Web server transforms are given a copy of the function's args. With the `sentry()` plugin, building the web app failed with `Maximum call stack size exceeded`, as its build hook called itself.
- Updated dependencies [[`5738e1c`](https://github.com/ballast-js/ballast/commit/5738e1c6f6a4d4b390f0cfdd712df4c6fb04a3c1), [`66a7d88`](https://github.com/ballast-js/ballast/commit/66a7d88ecb2a974f9b8e82f798bc825e44ae0bb1)]:
  - @ballast-js/core@0.7.0
  - @ballast-js/errors@0.7.0
  - @ballast-js/config@0.7.0

## 0.6.1

### Patch Changes

- [#36](https://github.com/ballast-js/ballast/pull/36) [`e9d09de`](https://github.com/ballast-js/ballast/commit/e9d09deccc1d0c3e74843344c484550f903bb14a) - Name a page request after the full pattern of the routes it matched when `tracing` is on. Sentry's wrapper of the request handler renamed a page's request to the last matched route's own `path`, so a nested route's page showed up as `GET /shifts` while the data requests that follow it were `GET /schedules/:scheduleId/shifts`. Both now have the full name. `appServer`'s `tracing` now also needs `getActiveSpan`, `getRootSpan`, `updateSpanName` and `getCurrentScope` from the SDK, which `@sentry/react-router` has.
- Updated dependencies []:
  - @ballast-js/config@0.6.1
  - @ballast-js/database@0.6.1
  - @ballast-js/errors@0.6.1
  - @ballast-js/jobs@0.6.1

## 0.6.0

### Minor Changes

- [#33](https://github.com/ballast-js/ballast/pull/33) [`81b7baf`](https://github.com/ballast-js/ballast/commit/81b7baf86b31d601b06d392808d419a432b580b7) - Add `@ballast-js/app/vite`, with `appVite()` for `vite.config.ts`. It makes the production server build bundle `drizzle-orm`, so `pg` goes through Sentry's build-time instrumentation and database queries are recorded as spans. Before, requests had spans in Sentry but the queries under them did not, because Vite left `drizzle-orm/node-postgres` external and nothing else imports `pg`. It leaves `vite dev` alone.

### Patch Changes

- Updated dependencies []:
  - @ballast-js/config@0.6.0
  - @ballast-js/database@0.6.0
  - @ballast-js/errors@0.6.0
  - @ballast-js/jobs@0.6.0

## 0.5.3

### Patch Changes

- [#31](https://github.com/ballast-js/ballast/pull/31) [`3c1b324`](https://github.com/ballast-js/ballast/commit/3c1b32473bc3681dbecc05aa12fe5a18e1c693ec) - Fix the order of `appServer`'s instrumentations when `tracing` is on. React Router runs the last instrumentation outermost, and 0.5.2 had them the wrong way round, so a request's `http.server` span was still started on the process-wide trace while its middleware and loader spans got the request's own. Requests now get one trace each, with the `http.server` span at its root.
- Updated dependencies []:
  - @ballast-js/config@0.5.3
  - @ballast-js/database@0.5.3
  - @ballast-js/errors@0.5.3
  - @ballast-js/jobs@0.5.3

## 0.5.2

### Patch Changes

- [#29](https://github.com/ballast-js/ballast/pull/29) [`582c1f4`](https://github.com/ballast-js/ballast/commit/582c1f4db4423164c5e64e95474a978801056542) - `appServer`'s `tracing` starts each request on a trace of its own, in its own Sentry scope. Before, every request in a warm Lambda got the same trace ID (and shared tags and breadcrumbs), because the Lambda handler doesn't go through the Node HTTP integration that normally forks a scope per request. A request that arrives with `sentry-trace` and `baggage` headers, such as the browser's data requests, continues that trace.
- Updated dependencies []:
  - @ballast-js/config@0.5.2
  - @ballast-js/database@0.5.2
  - @ballast-js/errors@0.5.2
  - @ballast-js/jobs@0.5.2

## 0.5.1

### Patch Changes

- [#27](https://github.com/ballast-js/ballast/pull/27) [`821fa03`](https://github.com/ballast-js/ballast/commit/821fa036b178a64875d4f7180cd56d560778d543) - `@ballast-js/jobs` is now a dependency of `@ballast-js/app`, not an optional peer. `@ballast-js/app/sst` imports its types, and an app without jobs (so without that package installed) failed to type-check `sst.config.ts`.
- Updated dependencies []:
  - @ballast-js/config@0.5.1
  - @ballast-js/database@0.5.1
  - @ballast-js/errors@0.5.1
  - @ballast-js/jobs@0.5.1

## 0.5.0

### Minor Changes

- [#24](https://github.com/ballast-js/ballast/pull/24) [`4069698`](https://github.com/ballast-js/ballast/commit/406969865652f8f89e3d8c2d3c0aa39ef7f5e61b) - New package: `@ballast-js/app/sst`'s `appInfra` creates an app's migrator, web app, jobs queue and sweeps from one description, and applies the rules that tie them together (everything waits for the migrator, every function gets the same settings, secrets linked to the server function alone, Sentry source maps and release).

  `appServer` and `appClient` (`@ballast-js/app/server` and `/client`) do the same for `entry.server.tsx` and `entry.client.tsx`: Sentry setup, error reporting that waits for the report before a Lambda freezes, React Router's streaming request handler, and hydration.

### Patch Changes

- Updated dependencies []:
  - @ballast-js/config@0.5.0
  - @ballast-js/database@0.5.0
  - @ballast-js/errors@0.5.0
  - @ballast-js/jobs@0.5.0
