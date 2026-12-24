---
"@ballast-js/jobs": patch
"@ballast-js/app": patch
"@ballast-js/core": patch
---

Jobs can be kept in Postgres, by pg-boss, for an app that runs in a container: list `pgBossJobs()` in place of `jobs()`, and no SQS queue is needed. The container's release step creates the queue, and its worker runs the jobs. `appInfra` refuses it, as Lambda can't run the worker.

`jobs.queueAfterCommit(db, fn)` runs a transaction and queues jobs only if it commits: as part of the transaction with pg-boss, and right after it otherwise.
