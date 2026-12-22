---
"@ballast-js/jobs": minor
---

- `@ballast-js/jobs/testing`: `describeWorkTrackerContract`, the tests every `WorkTracker` has to pass, and `runJobInline`, which makes a job's `perform()` run its handler and wait for it. Both need Vitest.
- `createWorkClaims` also returns `pruneAndReportWork(now, { errors })`, the daily tidy of the claims: it deletes old completed ones and reports the ones that keep being retried.
