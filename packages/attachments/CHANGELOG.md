# @ballast-js/attachments

## 0.11.4

### Patch Changes

- Updated dependencies []:
  - @ballast-js/core@0.11.4
  - @ballast-js/database@0.11.4

## 0.11.3

### Patch Changes

- Updated dependencies []:
  - @ballast-js/core@0.11.3
  - @ballast-js/database@0.11.3

## 0.11.2

### Patch Changes

- [#123](https://github.com/ballast-js/ballast/pull/123) [`a709df4`](https://github.com/ballast-js/ballast/commit/a709df4dbe497edfd801a9c94e47d09f7a8d90a1) - Add `fakeDirectUploads()` in `@ballast-js/attachments/client/testing`, which fakes what `directUpload()` talks to so that component tests can run it.
- Updated dependencies []:
  - @ballast-js/core@0.11.2
  - @ballast-js/database@0.11.2

## 0.11.1

### Patch Changes

- [#116](https://github.com/ballast-js/ballast/pull/116) [`56c1862`](https://github.com/ballast-js/ballast/commit/56c18623f6335a5fc0d6bc105a4a667ef78631ed) - Variants of files with the same name in different folders no longer share a storage key, which overwrote one with the other and failed the job. Keys made by `newUploadKey` name their variants as before; for any other key, the variant's key now includes all of it. Variants already made stay where they are, and missing ones are made the next time they're queued.
- Updated dependencies []:
  - @ballast-js/core@0.11.1
  - @ballast-js/database@0.11.1

## 0.11.0

### Minor Changes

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

- [#113](https://github.com/ballast-js/ballast/pull/113) [`27db8ef`](https://github.com/ballast-js/ballast/commit/27db8ef0648745280ee4c70405a247fc2e312edd) - Attachments on SQLite, through libSQL: `@ballast-js/attachments/libsql/drizzle`, `/libsql/server` and `/libsql/images`, alongside the `pg/` ones.

  `retryWhileBusy` from `@ballast-js/database/libsql/busy` retries a write that finds a SQLite database busy, as Ballast's own now do.

- Updated dependencies [[`11cbbb3`](https://github.com/ballast-js/ballast/commit/11cbbb3a3b43841f5842dac048bf7b5f572e6ad7), [`52f3e96`](https://github.com/ballast-js/ballast/commit/52f3e964a97463e739eb390253af827425bc3d44), [`a5fd007`](https://github.com/ballast-js/ballast/commit/a5fd00776593f3b6598aa228ce73cd0155a80905), [`27db8ef`](https://github.com/ballast-js/ballast/commit/27db8ef0648745280ee4c70405a247fc2e312edd)]:
  - @ballast-js/core@0.11.0
  - @ballast-js/database@0.11.0

## 0.10.4

### Patch Changes

- Updated dependencies [[`27511db`](https://github.com/ballast-js/ballast/commit/27511dbc66a654a4251637d66b58e603a8b06c02)]:
  - @ballast-js/core@0.10.4
  - @ballast-js/database@0.10.4

## 0.10.3

### Patch Changes

- Updated dependencies []:
  - @ballast-js/core@0.10.3
  - @ballast-js/database@0.10.3

## 0.10.2

### Patch Changes

- [#97](https://github.com/ballast-js/ballast/pull/97) [`fe3b20c`](https://github.com/ballast-js/ballast/commit/fe3b20cad16c5605d06e76bba2b6ad6edc2cae8b) - Presigned uploads no longer carry a checksum of an empty body when the S3 endpoint comes from `AWS_ENDPOINT_URL_S3` rather than `s3Store`'s `endpoint`, which made some services answer `BadDigest`.
- Updated dependencies [[`c86a01f`](https://github.com/ballast-js/ballast/commit/c86a01f4ebd51d43f4420e1b1c974c1d436e2ebf)]:
  - @ballast-js/database@0.10.2
  - @ballast-js/core@0.10.2

## 0.10.1

### Patch Changes

- Updated dependencies []:
  - @ballast-js/core@0.10.1
  - @ballast-js/database@0.10.1

## 0.10.0

### Minor Changes

- [#83](https://github.com/ballast-js/ballast/pull/83) [`cf20e1d`](https://github.com/ballast-js/ballast/commit/cf20e1d20bb055677a8e4afaae5fff954e5a874a) - Plugins now say what they need as plain data, and `appInfra` decides how to provide it. What's deployed is unchanged, so
  an app that uses `appInfra` with Ballast's plugins has nothing to do.

  **Breaking:**

  - `jobsQueueInfra`, `sweepsInfra` and `databaseMigratorInfra` are now imported from `@ballast-js/app/sst`, not
    `@ballast-js/jobs/sst` or `@ballast-js/database/sst`, which are gone.
  - A plugin's `resources`, and the `InfraResource` types in `@ballast-js/core/sst`, are replaced by `needs`, which is
    internal for now.
  - The plugins' own modules `jobs/resources`, `jobs/sweeps-resources`, `database/resources` and `attachments/sst` are gone.

### Patch Changes

- [#80](https://github.com/ballast-js/ballast/pull/80) [`4bac388`](https://github.com/ballast-js/ballast/commit/4bac388f1b555d825b63548dbc459e93391ee1cc) - `s3Store` works with S3-compatible services such as Cloudflare R2: it takes an `endpoint`, `forcePathStyle` and
  `acls: false`. It also takes a `publicBaseUrl`, to serve files through a CDN or your own domain. Without these, nothing
  changes.
- Updated dependencies [[`472cd45`](https://github.com/ballast-js/ballast/commit/472cd452c4569e70d6b0a200d9696fb1c080b446), [`6a695c5`](https://github.com/ballast-js/ballast/commit/6a695c50de30aa6d129640ee6efddc68046a9510), [`cf20e1d`](https://github.com/ballast-js/ballast/commit/cf20e1d20bb055677a8e4afaae5fff954e5a874a), [`f3ef364`](https://github.com/ballast-js/ballast/commit/f3ef3642db7e8338a08d0037d578879350ff8eae)]:
  - @ballast-js/database@0.10.0
  - @ballast-js/core@0.10.0

## 0.9.0

### Patch Changes

- Updated dependencies [[`3109656`](https://github.com/ballast-js/ballast/commit/31096561c04f66eeb215bc6135c5e6b70b7e1027), [`904e554`](https://github.com/ballast-js/ballast/commit/904e55466af907565d912a0f5a1daa6c2f5dfd1c), [`dca70fd`](https://github.com/ballast-js/ballast/commit/dca70fd1f87a1b3532af4c2ed33ffba35c9046d4)]:
  - @ballast-js/core@0.9.0
  - @ballast-js/database@0.9.0

## 0.8.1

### Patch Changes

- Updated dependencies []:
  - @ballast-js/core@0.8.1
  - @ballast-js/database@0.8.1

## 0.8.0

### Patch Changes

- Updated dependencies []:
  - @ballast-js/database@0.8.0
  - @ballast-js/core@0.8.0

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

- Updated dependencies [[`5738e1c`](https://github.com/ballast-js/ballast/commit/5738e1c6f6a4d4b390f0cfdd712df4c6fb04a3c1), [`66a7d88`](https://github.com/ballast-js/ballast/commit/66a7d88ecb2a974f9b8e82f798bc825e44ae0bb1)]:
  - @ballast-js/core@0.7.0
  - @ballast-js/database@0.7.0

## 0.6.1

### Patch Changes

- Updated dependencies []:
  - @ballast-js/database@0.6.1

## 0.6.0

### Patch Changes

- Updated dependencies []:
  - @ballast-js/database@0.6.0

## 0.5.3

### Patch Changes

- Updated dependencies []:
  - @ballast-js/database@0.5.3

## 0.5.2

### Patch Changes

- Updated dependencies []:
  - @ballast-js/database@0.5.2

## 0.5.1

### Patch Changes

- Updated dependencies []:
  - @ballast-js/database@0.5.1

## 0.5.0

### Patch Changes

- Updated dependencies []:
  - @ballast-js/database@0.5.0

## 0.4.3

### Patch Changes

- [#22](https://github.com/ballast-js/ballast/pull/22) [`849d5ed`](https://github.com/ballast-js/ballast/commit/849d5ed51daf97de2408db73e5f3483e9ee2c7c5) - Take downloads: `contentTypes: "any"`, a `download` option that signs the file's real name into the upload, a per-upload `publicRead`, and the signed headers returned by `createDirectUpload` and sent by `directUpload`. The upload now signs `Content-Type`, so a PUT has to send the type it declared.
- Updated dependencies []:
  - @ballast-js/database@0.4.3

## 0.4.2

### Patch Changes

- [#19](https://github.com/ballast-js/ballast/pull/19) [`f18beb5`](https://github.com/ballast-js/ballast/commit/f18beb570870a624e93dfeac376b7350121ec5c8) - Add `@ballast-js/attachments`: files attached to records, with direct uploads to S3, per-record limits, image variants and cleanup.
- Updated dependencies []:
  - @ballast-js/database@0.4.2
