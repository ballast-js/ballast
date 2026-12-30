---
"@ballast-js/app": patch
---

`sstAppInfra` no longer puts its functions on `nodejs22.x`, which AWS Lambda deprecates in 2027. It takes a `runtime` for every function, and each function's options can give their own. Without one, SST's default applies, so upgrading can change the runtime your functions run on.
