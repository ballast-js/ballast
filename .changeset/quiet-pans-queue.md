---
"@ballast-js/jobs": patch
"@ballast-js/app": patch
"@ballast-js/core": patch
---

Jobs can be kept in Postgres, by pg-boss, for an app that runs in a container: list `postgresJobs()` in place of `jobs()`, and no SQS queue is needed. The container's release step creates the queue, and its worker runs the jobs. `appInfra` refuses it, as Lambda can't run the worker.
