---
"@ballast-js/app": patch
---

Web server transforms are given a copy of the function's args. With the `sentry()` plugin, building the web app failed with `Maximum call stack size exceeded`, as its build hook called itself.
