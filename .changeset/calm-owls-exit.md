---
"@ballast-js/database": patch
"@ballast-js/app": patch
---

`createPool` now sets `allowExitOnIdle`, so idle connections no longer keep a process running, such as a web server in a container after `SIGTERM`. Pass `allowExitOnIdle: false` for the old behavior. The container docs also say to size the pool for a single process.
