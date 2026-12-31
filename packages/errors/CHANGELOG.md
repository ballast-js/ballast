# @ballast-js/errors

## 0.11.4

### Patch Changes

- [#131](https://github.com/ballast-js/ballast/pull/131) [`09f2e7c`](https://github.com/ballast-js/ballast/commit/09f2e7c384c2906e2da2f8ff4e3ae65a6354a4e2) - Trace the Lambda functions that `sstAppInfra` creates. With `sentry()`'s `lambda` file using `@sentry/aws-serverless`, each invocation now has a span, with its Postgres queries under it. If its `init` samples traces, upgrading starts sending them, which counts against your Sentry quota.

- [#129](https://github.com/ballast-js/ballast/pull/129) [`40615d2`](https://github.com/ballast-js/ballast/commit/40615d22f435a16ac350892dbe0ee19ae805bbeb) - Stop `@sentry/aws-serverless` from also trying to wrap generated Lambda handlers, which `sentry()` already wraps. It logged "Could not resolve @sentry/aws-serverless/run-lambda-handler" with `debug` on.
- Updated dependencies []:
  - @ballast-js/core@0.11.4

## 0.11.3

### Patch Changes

- Updated dependencies []:
  - @ballast-js/core@0.11.3

## 0.11.2

### Patch Changes

- Updated dependencies []:
  - @ballast-js/core@0.11.2

## 0.11.1

### Patch Changes

- Updated dependencies []:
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

### Patch Changes

- Updated dependencies [[`11cbbb3`](https://github.com/ballast-js/ballast/commit/11cbbb3a3b43841f5842dac048bf7b5f572e6ad7), [`27db8ef`](https://github.com/ballast-js/ballast/commit/27db8ef0648745280ee4c70405a247fc2e312edd)]:
  - @ballast-js/core@0.11.0

## 0.10.4

### Patch Changes

- Updated dependencies [[`27511db`](https://github.com/ballast-js/ballast/commit/27511dbc66a654a4251637d66b58e603a8b06c02)]:
  - @ballast-js/core@0.10.4

## 0.10.3

### Patch Changes

- [#101](https://github.com/ballast-js/ballast/pull/101) [`fb460d1`](https://github.com/ballast-js/ballast/commit/fb460d1bdf4cb51a7856957ed45dd02e0503252e) - A container's release step and worker no longer crash when the `sentry()` plugin's `lambda` file uses `@sentry/aws-serverless`: that SDK's handler wrapper is now only used in Lambda.
- Updated dependencies []:
  - @ballast-js/core@0.10.3

## 0.10.2

### Patch Changes

- Updated dependencies []:
  - @ballast-js/core@0.10.2

## 0.10.1

### Patch Changes

- Updated dependencies []:
  - @ballast-js/core@0.10.1

## 0.10.0

### Patch Changes

- Updated dependencies [[`6a695c5`](https://github.com/ballast-js/ballast/commit/6a695c50de30aa6d129640ee6efddc68046a9510), [`cf20e1d`](https://github.com/ballast-js/ballast/commit/cf20e1d20bb055677a8e4afaae5fff954e5a874a), [`f3ef364`](https://github.com/ballast-js/ballast/commit/f3ef3642db7e8338a08d0037d578879350ff8eae)]:
  - @ballast-js/core@0.10.0

## 0.9.0

### Patch Changes

- Updated dependencies [[`3109656`](https://github.com/ballast-js/ballast/commit/31096561c04f66eeb215bc6135c5e6b70b7e1027), [`dca70fd`](https://github.com/ballast-js/ballast/commit/dca70fd1f87a1b3532af4c2ed33ffba35c9046d4)]:
  - @ballast-js/core@0.9.0

## 0.8.1

### Patch Changes

- [#46](https://github.com/ballast-js/ballast/pull/46) [`8859b1a`](https://github.com/ballast-js/ballast/commit/8859b1aab8ac7eecc1b66cbe15ebda925f9855b1) - In a Lambda, the `sentry()` plugin starts Sentry with `enableRuntimeChannelInjection: false`, which stops the warning
  that the deployment is missing a file from `@sentry/server-runtime-injection`.
- Updated dependencies []:
  - @ballast-js/core@0.8.1

## 0.8.0

### Patch Changes

- Updated dependencies []:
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

No changes in this release.

## 0.3.1

### Patch Changes

- [#10](https://github.com/ballast-js/ballast/pull/10) [`be0e4c0`](https://github.com/ballast-js/ballast/commit/be0e4c052350c1bf8a1137f92d14d79b4c85448a) - The packages now share one version number and are released together.

## 0.3.0

### Minor Changes

- [#6](https://github.com/ballast-js/ballast/pull/6) [`5e49d61`](https://github.com/ballast-js/ballast/commit/5e49d61019e62d9a05afed100ad78452374592d0) - Add `skipRoutineErrors` to `@ballast-js/errors/react-router`, so the browser's `onError` skips the 404s and 405s the server already skips.

## 0.2.0

### Minor Changes

- [`332b302`](https://github.com/ballast-js/ballast/commit/332b302cb60d2d2edd099bf614ab51ae62ed2a43) - Add `@ballast-js/errors/react-router`: `reactRouterErrors` gives `entry.server.tsx` its `handleError` and `instrumentations`, so that reports are sent before a Lambda can freeze, for every kind of request.

## 0.1.3

### Patch Changes

- [`31220cc`](https://github.com/ballast-js/ballast/commit/31220ccfb06a292f1458e628f1dd6ef9ad6cd5bd) - Fix source map uploads failing with "Cannot find module" when a bundler bundles the module, as SST does with
  `sst.config.ts`. You can import `@ballast-js/errors/sentry/sourcemaps` there directly.

## 0.1.2

### Patch Changes

- [`654b975`](https://github.com/ballast-js/ballast/commit/654b975626819c59fd3fa8b27e5870e87c5e63f6) - `uploadSourceMaps` no longer fails with "outside this session's scope" when uploading with a token.

## 0.1.1

### Patch Changes

- [`42b6968`](https://github.com/ballast-js/ballast/commit/42b6968ac72d37a8ee685c035d7507a2363965dd) - `uploadSourceMaps` no longer waits for Sentry to process an upload, which `@sentry/cli` 4 otherwise does in CI.
