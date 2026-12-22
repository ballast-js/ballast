---
"@ballast-js/errors": patch
---

In a Lambda, the `sentry()` plugin starts Sentry with `enableRuntimeChannelInjection: false`, which stops the warning
that the deployment is missing a file from `@sentry/server-runtime-injection`.
