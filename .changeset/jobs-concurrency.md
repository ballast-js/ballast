---
"@ballast-js/jobs": patch
---

New `maximumConcurrency` option on `jobs()` and `jobsQueueInfra`: the most consumer Lambdas that can run at once. There's still no limit by default.
