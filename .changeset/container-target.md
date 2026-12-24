---
"@ballast-js/app": minor
"@ballast-js/core": patch
"@ballast-js/jobs": minor
"@ballast-js/database": minor
---

An app can now run as plain Node processes in a container. `ballast-container build` writes a release entry, which runs
the migrator, and a worker entry, which consumes jobs from SQS and runs sweeps, from the same Ballast config as
`appInfra` uses. See `@ballast-js/app`'s README.

- `createSqsWorker`, from `@ballast-js/jobs/sqs-worker`, is an SQS consumer that fetches its own messages.
- `@ballast-js/database/node` has the migrator and a lock for a Node process, with secrets from the environment.

**Breaking:** `jobs()`'s options are now ones that mean the same wherever it's deployed. It refuses the old ones, so that
a queue isn't replaced by leaving its name behind:

| Before | Now |
| --- | --- |
| `jobs({ consumerTimeoutMinutes })` | `jobs({ timeoutMinutes })` |
| `jobs({ name })` | `appInfra`'s `pluginOptions: { jobs: { name } }` |
| `jobs({ maximumConcurrency })` | `appInfra`'s `pluginOptions: { jobs: { maximumConsumers } }` |

`jobs({ concurrency })` is new: the most jobs each consumer runs at once.
