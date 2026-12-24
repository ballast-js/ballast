---
"@ballast-js/errors": patch
"@ballast-js/app": patch
---

A container's release step and worker no longer crash when the `sentry()` plugin's `lambda` file uses `@sentry/aws-serverless`: that SDK's handler wrapper is now only used in Lambda.
