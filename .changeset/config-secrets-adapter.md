---
"@ballast-js/config": minor
"@ballast-js/database": patch
---

`loadEnv` no longer needs `sst`: where secrets come from is an adapter, and SST's is in `@ballast-js/config/sst-secrets`.

**Breaking, if you deploy with SST:** pass the adapter, or linked secrets aren't read. The app may still start, with a
secret marked `.optionalLocally()` silently `undefined`.

```ts
import { sstSecrets } from "@ballast-js/config/sst-secrets";

export const env = loadEnv(manifest, { secrets: sstSecrets });
```

This applies to `loadEnv` from both `/env` and `/react-router`. Their second argument is now an options object, so if you
passed an environment to read, pass it as `{ source }`.
