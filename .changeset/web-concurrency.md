---
"@ballast-js/app": patch
---

New `web.concurrency` option on `appInfra`: the web function's reserved concurrency, as a number or worked out from `{ databaseConnections, poolSize }`. There is still no limit by default, but a deploy now warns when none is set. `web.concurrency: false` says none is meant.
