---
"@ballast-js/app": minor
---

New package: `@ballast-js/app/sst`'s `appInfra` creates an app's migrator, web app, jobs queue and sweeps from one description, and applies the rules that tie them together (everything waits for the migrator, every function gets the same settings, secrets linked to the server function alone, Sentry source maps and release).

`appServer` and `appClient` (`@ballast-js/app/server` and `/client`) do the same for `entry.server.tsx` and `entry.client.tsx`: Sentry setup, error reporting that waits for the report before a Lambda freezes, React Router's streaming request handler, and hydration.
