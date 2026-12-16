---
"@ballast-js/database": minor
---

**Breaking:** `createMigratorHandler` no longer reads `process.env.DATABASE_URL`. Pass `connectionString` (or
`poolConfig`, as before): `createMigratorHandler({ connectionString: env.DATABASE_URL })`.
