---
"@ballast-js/database": minor
"@ballast-js/jobs": minor
"@ballast-js/attachments": minor
"@ballast-js/app": patch
---

**Breaking:** what only works with Postgres now says so. The names change and nothing else does: no migration is needed.

| Before | After |
| --- | --- |
| `database()` | `pgDatabase()` |
| `@ballast-js/database/pool`, `createPool` | `@ballast-js/database/pg/pool`, `createPgPool` |
| `@ballast-js/database/testing`, `createTestDatabase` | `@ballast-js/database/pg/testing`, `createPgTestDatabase` |
| `@ballast-js/database/migrator`, `createMigratorHandler` | `@ballast-js/database/pg/migrator`, `createPgMigratorHandler` |
| `@ballast-js/database/lambda`, `/node` | `@ballast-js/database/pg/lambda`, `/pg/node` |
| `withAdvisoryLock`, `lockAdvisory` | `withPgAdvisoryLock`, `lockPgAdvisory` |
| `@ballast-js/jobs/claims`, `workClaimsTable`, `createWorkClaims` | `@ballast-js/jobs/pg/claims`, `pgWorkClaimsTable`, `createPgWorkClaims` |
| `@ballast-js/attachments/drizzle`, `attachmentTables` | `@ballast-js/attachments/pg/drizzle`, `pgAttachmentTables` |
| `@ballast-js/attachments/server`, `createAttachments` | `@ballast-js/attachments/pg/server`, `createPgAttachments` |
| `@ballast-js/attachments/images`, `createImageVariants` | `@ballast-js/attachments/pg/images`, `createPgImageVariants` |

Their types are renamed to match, such as `AttachmentTables` to `PgAttachmentTables`, and `Db` to `PgDb`. Run `appInfra` or the container build again, so that the generated files import the new paths.
