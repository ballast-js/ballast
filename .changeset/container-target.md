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
