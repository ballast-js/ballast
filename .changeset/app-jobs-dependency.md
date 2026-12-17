---
"@ballast-js/app": patch
---

`@ballast-js/jobs` is now a dependency of `@ballast-js/app`, not an optional peer. `@ballast-js/app/sst` imports its types, and an app without jobs (so without that package installed) failed to type-check `sst.config.ts`.
