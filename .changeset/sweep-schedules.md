---
"@ballast-js/jobs": minor
---

**Breaking:** sweep schedules are no longer AWS's `rate(...)` and `cron(...)` strings. Write `{ every: "5 minutes" }` for a
rate, or `{ cron: "0 14 * * 1" }` for a standard five-field cron expression in UTC. In AWS's cron, drop the year, write
`?` as `*`, and take 1 from numbered days of the week, so that Sunday is 0.
