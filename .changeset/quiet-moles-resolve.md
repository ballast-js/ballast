---
"@ballast-js/app": patch
---

`appInfra` loads plugins' modules with the app's own Vite. Under `sst deploy` or `sst diff` it could pick up the older Vite SST keeps in `.sst/platform`, and fail with `createRunnableDevEnvironment is not a function`.
