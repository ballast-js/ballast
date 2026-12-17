---
"@ballast-js/app": minor
---

Add `@ballast-js/app/vite`, with `appVite()` for `vite.config.ts`. It makes the production server build bundle `drizzle-orm`, so `pg` goes through Sentry's build-time instrumentation and database queries are recorded as spans. Before, requests had spans in Sentry but the queries under them did not, because Vite left `drizzle-orm/node-postgres` external and nothing else imports `pg`. It leaves `vite dev` alone.
