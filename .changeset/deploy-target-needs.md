---
"@ballast-js/app": minor
"@ballast-js/core": minor
"@ballast-js/jobs": minor
"@ballast-js/database": minor
"@ballast-js/attachments": minor
---

Plugins now say what they need as plain data, and `appInfra` decides how to provide it. What's deployed is unchanged, so
an app that uses `appInfra` with Ballast's plugins has nothing to do.

**Breaking:**

- `jobsQueueInfra`, `sweepsInfra` and `databaseMigratorInfra` are now imported from `@ballast-js/app/sst`, not
  `@ballast-js/jobs/sst` or `@ballast-js/database/sst`, which are gone.
- `sweepResourceName` is no longer exported by `@ballast-js/jobs/sweeps`. It comes from `@ballast-js/app/sst`.
- A plugin's `resources`, and the `InfraResource` types in `@ballast-js/core/sst`, are replaced by `needs`, which is
  internal for now.
- The plugins' own modules `jobs/resources`, `jobs/sweeps-resources`, `database/resources` and `attachments/sst` are gone.
