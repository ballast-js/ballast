---
"@ballast-js/database": patch
"@ballast-js/jobs": patch
---

SQLite, through libSQL: `libsqlDatabase()` in place of `database()` migrates it on every deploy, and `createLibsqlTestDatabase` gives tests one without a server. `pg` is now an optional peer dependency of `@ballast-js/database`.

`queueAfterCommit` now accepts a SQLite database, which it failed to type-check before.
