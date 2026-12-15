---
"@ballast-js/errors": patch
---

`uploadSourceMaps` no longer waits for Sentry to process an upload, which `@sentry/cli` 4 otherwise does in CI.
