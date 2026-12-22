---
"@ballast-js/config": minor
"@ballast-js/app": minor
---

A secret can take its value from somewhere other than `sst secret set`: name it in `values` (for `appInfra` or `configInfra`), and it's linked from there under the same name. The app reads it as before.
