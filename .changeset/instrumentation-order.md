---
"@ballast-js/app": patch
---

Fix the order of `appServer`'s instrumentations when `tracing` is on. React Router runs the last instrumentation outermost, and 0.5.2 had them the wrong way round, so a request's `http.server` span was still started on the process-wide trace while its middleware and loader spans got the request's own. Requests now get one trace each, with the `http.server` span at its root.
