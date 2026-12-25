---
"@ballast-js/attachments": patch
"@ballast-js/core": patch
"@ballast-js/database": patch
"@ballast-js/jobs": patch
---

Attachments on SQLite, through libSQL: `@ballast-js/attachments/libsql/drizzle`, `/libsql/server` and `/libsql/images`, alongside the `pg/` ones.

`retryWhileBusy` from `@ballast-js/database/libsql/busy` retries a write that finds a SQLite database busy, as Ballast's own now do.
