---
"@ballast-js/app": patch
"@ballast-js/core": patch
"@ballast-js/jobs": patch
---

A `web.concurrency` connection budget now covers the whole app: `databaseConnections` is what all its functions may hold, and the web function gets what the jobs consumer and sweeps leave. With `jobs()`, a budget needs its `maximumConcurrency`.
