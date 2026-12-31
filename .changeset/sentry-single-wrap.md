---
"@ballast-js/errors": patch
---

Stop `@sentry/aws-serverless` from also trying to wrap generated Lambda handlers, which `sentry()` already wraps. It logged "Could not resolve @sentry/aws-serverless/run-lambda-handler" with `debug` on.
