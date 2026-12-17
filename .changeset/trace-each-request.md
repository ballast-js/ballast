---
"@ballast-js/app": patch
---

`appServer`'s `tracing` starts each request on a trace of its own, in its own Sentry scope. Before, every request in a warm Lambda got the same trace ID (and shared tags and breadcrumbs), because the Lambda handler doesn't go through the Node HTTP integration that normally forks a scope per request. A request that arrives with `sentry-trace` and `baggage` headers, such as the browser's data requests, continues that trace.
