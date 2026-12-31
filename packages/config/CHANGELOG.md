# @ballast-js/config

## 0.11.4

No changes in this release.

## 0.11.3

No changes in this release.

## 0.11.2

No changes in this release.

## 0.11.1

No changes in this release.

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

## 0.10.4

No changes in this release.

## 0.10.3

No changes in this release.

## 0.10.2

### Patch Changes

- [#99](https://github.com/ballast-js/ballast/pull/99) [`58f2ffa`](https://github.com/ballast-js/ballast/commit/58f2ffade949ce929a72ac1f4cfeaa00607885ca) - With `NODE_ENV=production`, `envSecrets` now fails at startup without a secret that a deploy requires, including one marked `optionalLocally()`, as `sstSecrets` does in Lambda. `sstSecrets` now does the same outside Lambda, for an app that also runs in a container. Mark a secret `optional()` if a production app can run without it.

## 0.10.1

### Patch Changes

- [#91](https://github.com/ballast-js/ballast/pull/91) [`fc80f42`](https://github.com/ballast-js/ballast/commit/fc80f42f5485674176eb2cdcea85294b0ca0afdd) - `sst.config.ts` type-checks each of `appInfra`'s and `configInfra`'s `values` against its setting's schema, so a value outside a `z.enum` fails `tsc`. SST outputs are accepted as before. A plain `string` is no longer accepted for a setting with a narrower type, even if it always holds a valid value: narrow the variable's type if `tsc` reports one.

## 0.10.0

### Minor Changes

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

## 0.9.0

No changes in this release.

## 0.8.1

No changes in this release.

## 0.8.0

### Minor Changes

- [#44](https://github.com/ballast-js/ballast/pull/44) [`49917db`](https://github.com/ballast-js/ballast/commit/49917db25c4e2c1311975cffb5cb3b29adad8061) - A secret can take its value from somewhere other than `sst secret set`: name it in `values` (for `appInfra` or `configInfra`), and it's linked from there under the same name. The app reads it as before.

## 0.7.0

No changes in this release.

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

### Patch Changes

- [#17](https://github.com/ballast-js/ballast/pull/17) [`186c962`](https://github.com/ballast-js/ballast/commit/186c9622ebf91d1d68e69fa1bd64207fc272ab87) - Add `@ballast-js/config/console`: a REPL with a stage's secrets loaded, which asks for confirmation before opening
  production.

## 0.4.1

### Patch Changes

- [#14](https://github.com/ballast-js/ballast/pull/14) [`07471ad`](https://github.com/ballast-js/ballast/commit/07471ad4b72c4e145a28374e0adb1492927142e0) - Add `@ballast-js/config/react-router`, whose `loadEnv` lets React Router prerender pages in a build that isn't given the
  secrets.

## 0.4.0

No changes in this release.

## 0.3.1

### Patch Changes

- [#10](https://github.com/ballast-js/ballast/pull/10) [`be0e4c0`](https://github.com/ballast-js/ballast/commit/be0e4c052350c1bf8a1137f92d14d79b4c85448a) - The packages now share one version number and are released together.

## 0.1.0

### Minor Changes

- [#8](https://github.com/ballast-js/ballast/pull/8) [`c8b23ab`](https://github.com/ballast-js/ballast/commit/c8b23ab4704ce3a47c62cd333fb4e83b7f9f7815) - First release: one manifest for runtime validation and the SST secrets, links and environment.
