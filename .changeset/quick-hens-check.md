---
"@ballast-js/config": patch
"@ballast-js/app": patch
---

With `NODE_ENV=production`, `envSecrets` now fails at startup without a secret that a deploy requires, including one marked `optionalLocally()`, as `sstSecrets` does in Lambda. `sstSecrets` now does the same outside Lambda, for an app that also runs in a container. Mark a secret `optional()` if a production app can run without it.
