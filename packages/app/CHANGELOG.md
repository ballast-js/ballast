# @ballast-js/app

## 0.6.1

### Patch Changes

- [#36](https://github.com/ballast-js/ballast/pull/36) [`e9d09de`](https://github.com/ballast-js/ballast/commit/e9d09deccc1d0c3e74843344c484550f903bb14a) - Name a page request after the full pattern of the routes it matched when `tracing` is on. Sentry's wrapper of the request handler renamed a page's request to the last matched route's own `path`, so a nested route's page showed up as `GET /shifts` while the data requests that follow it were `GET /schedules/:scheduleId/shifts`. Both now have the full name. `appServer`'s `tracing` now also needs `getActiveSpan`, `getRootSpan`, `updateSpanName` and `getCurrentScope` from the SDK, which `@sentry/react-router` has.
- Updated dependencies []:
  - @ballast-js/config@0.6.1
  - @ballast-js/database@0.6.1
  - @ballast-js/errors@0.6.1
  - @ballast-js/jobs@0.6.1

## 0.6.0

### Minor Changes

- [#33](https://github.com/ballast-js/ballast/pull/33) [`81b7baf`](https://github.com/ballast-js/ballast/commit/81b7baf86b31d601b06d392808d419a432b580b7) - Add `@ballast-js/app/vite`, with `appVite()` for `vite.config.ts`. It makes the production server build bundle `drizzle-orm`, so `pg` goes through Sentry's build-time instrumentation and database queries are recorded as spans. Before, requests had spans in Sentry but the queries under them did not, because Vite left `drizzle-orm/node-postgres` external and nothing else imports `pg`. It leaves `vite dev` alone.

### Patch Changes

- Updated dependencies []:
  - @ballast-js/config@0.6.0
  - @ballast-js/database@0.6.0
  - @ballast-js/errors@0.6.0
  - @ballast-js/jobs@0.6.0

## 0.5.3

### Patch Changes

- [#31](https://github.com/ballast-js/ballast/pull/31) [`3c1b324`](https://github.com/ballast-js/ballast/commit/3c1b32473bc3681dbecc05aa12fe5a18e1c693ec) - Fix the order of `appServer`'s instrumentations when `tracing` is on. React Router runs the last instrumentation outermost, and 0.5.2 had them the wrong way round, so a request's `http.server` span was still started on the process-wide trace while its middleware and loader spans got the request's own. Requests now get one trace each, with the `http.server` span at its root.
- Updated dependencies []:
  - @ballast-js/config@0.5.3
  - @ballast-js/database@0.5.3
  - @ballast-js/errors@0.5.3
  - @ballast-js/jobs@0.5.3

## 0.5.2

### Patch Changes

- [#29](https://github.com/ballast-js/ballast/pull/29) [`582c1f4`](https://github.com/ballast-js/ballast/commit/582c1f4db4423164c5e64e95474a978801056542) - `appServer`'s `tracing` starts each request on a trace of its own, in its own Sentry scope. Before, every request in a warm Lambda got the same trace ID (and shared tags and breadcrumbs), because the Lambda handler doesn't go through the Node HTTP integration that normally forks a scope per request. A request that arrives with `sentry-trace` and `baggage` headers, such as the browser's data requests, continues that trace.
- Updated dependencies []:
  - @ballast-js/config@0.5.2
  - @ballast-js/database@0.5.2
  - @ballast-js/errors@0.5.2
  - @ballast-js/jobs@0.5.2

## 0.5.1

### Patch Changes

- [#27](https://github.com/ballast-js/ballast/pull/27) [`821fa03`](https://github.com/ballast-js/ballast/commit/821fa036b178a64875d4f7180cd56d560778d543) - `@ballast-js/jobs` is now a dependency of `@ballast-js/app`, not an optional peer. `@ballast-js/app/sst` imports its types, and an app without jobs (so without that package installed) failed to type-check `sst.config.ts`.
- Updated dependencies []:
  - @ballast-js/config@0.5.1
  - @ballast-js/database@0.5.1
  - @ballast-js/errors@0.5.1
  - @ballast-js/jobs@0.5.1

## 0.5.0

### Minor Changes

- [#24](https://github.com/ballast-js/ballast/pull/24) [`4069698`](https://github.com/ballast-js/ballast/commit/406969865652f8f89e3d8c2d3c0aa39ef7f5e61b) - New package: `@ballast-js/app/sst`'s `appInfra` creates an app's migrator, web app, jobs queue and sweeps from one description, and applies the rules that tie them together (everything waits for the migrator, every function gets the same settings, secrets linked to the server function alone, Sentry source maps and release).

  `appServer` and `appClient` (`@ballast-js/app/server` and `/client`) do the same for `entry.server.tsx` and `entry.client.tsx`: Sentry setup, error reporting that waits for the report before a Lambda freezes, React Router's streaming request handler, and hydration.

### Patch Changes

- Updated dependencies []:
  - @ballast-js/config@0.5.0
  - @ballast-js/database@0.5.0
  - @ballast-js/errors@0.5.0
  - @ballast-js/jobs@0.5.0
