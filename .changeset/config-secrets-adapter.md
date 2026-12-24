---
"@ballast-js/config": minor
"@ballast-js/database": patch
---

`loadEnv` no longer needs `sst`: where secrets come from is an adapter, and SST's is in `@ballast-js/config/sst-secrets`.

**Breaking:** `loadEnv`, from both `/env` and `/react-router`, now requires `secrets`. If you deploy with SST, pass its
adapter:

```ts
import { sstSecrets } from "@ballast-js/config/sst-secrets";

export const env = loadEnv(manifest, { secrets: sstSecrets });
```

To read secrets from `process.env` alone, pass `envSecrets`, from `@ballast-js/config/env`. `null` is for an app with no
secrets: any the manifest declares are left unset. The second argument is now this options object, so if
you passed an environment to read, pass it as `source` in it.
