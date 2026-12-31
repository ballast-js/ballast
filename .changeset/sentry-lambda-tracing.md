---
"@ballast-js/errors": patch
---

Trace the Lambda functions that `sstAppInfra` creates. With `sentry()`'s `lambda` file using `@sentry/aws-serverless`, each invocation now has a span, with its Postgres queries under it. If its `init` samples traces, upgrading starts sending them, which counts against your Sentry quota.
