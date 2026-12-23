---
"@ballast-js/database": patch
---

New `createPool` in `@ballast-js/database/pool`: a `pg` pool with defaults that suit Lambda (`max: 3`, a 5-minute idle timeout, UTC sessions and an `error` listener), all of which can be overridden. The `database()` plugin now also bundles `@ballast-js/database` into the server build, so that the pool's queries are traced.
