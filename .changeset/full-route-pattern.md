---
"@ballast-js/app": patch
---

Name a page request after the full pattern of the routes it matched when `tracing` is on. Sentry's wrapper of the request handler renamed a page's request to the last matched route's own `path`, so a nested route's page showed up as `GET /shifts` while the data requests that follow it were `GET /schedules/:scheduleId/shifts`. Both now have the full name. `appServer`'s `tracing` now also needs `getActiveSpan`, `getRootSpan`, `updateSpanName` and `getCurrentScope` from the SDK, which `@sentry/react-router` has.
