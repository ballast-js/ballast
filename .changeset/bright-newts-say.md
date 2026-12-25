---
"@ballast-js/app": minor
"@ballast-js/config": minor
"@ballast-js/core": minor
"@ballast-js/database": minor
"@ballast-js/errors": minor
"@ballast-js/jobs": minor
"@ballast-js/mail": minor
---

**Breaking:** what assumes SQS, SES or SST now says so.

| Before | After |
| --- | --- |
| `jobs()` | `sqsJobs()` |
| `@ballast-js/jobs/runtime` | `@ballast-js/jobs/sqs-runtime` |
| `JobsDeployOptions` | `SqsJobsDeployOptions` |
| `mail()` | `sesMail()` |
| `appInfra`, `AppInfraOptions` | `sstAppInfra`, `SstAppInfraOptions` |
| `jobsQueueInfra`, `sweepsInfra`, `databaseMigratorInfra` | `sstSqsQueueInfra`, `sstSweepsInfra`, `sstMigratorInfra` |
| `@ballast-js/config/console`, `openConsole` | `@ballast-js/config/sst-console`, `openSstConsole` |
| `configInfra`, `DeployValues`, `LinkedSecret` | `sstConfigInfra`, `SstDeployValues`, `SstLinkedSecret` |
| `@ballast-js/database/pg/lambda`, `/libsql/lambda`, `createDeployedMigrator` | `@ballast-js/database/pg/sst`, `/libsql/sst`, `createSstMigrator` |

For plugin authors: a plugin's `infra` is now `sstInfra`, and the types for it start with `Sst`, such as `SstAppInfraTransforms`.

**What's deployed doesn't change.** The plugins keep their names (`jobs`, `mail`), so `pluginOptions` is as before, and so are the resources' names and the `JOBS_QUEUE_URL` variable.
