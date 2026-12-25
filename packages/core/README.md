# @ballast-js/core

The types and helpers that Ballast's packages share. You probably won't need to install it yourself: the packages that
use it depend on it.

It's mostly about **transforms**, which are how one package adds to what another builds (for example,
`@ballast-js/errors` adding Sentry to `@ballast-js/app`) without either having to know much about the other. A
transform gets a value, and returns the value to use instead:

```ts
import { applyTransformList, type TransformList } from "@ballast-js/core/transforms";

const transforms: TransformList<string[]> = [(list) => [...list, "b"], (list) => [...list, "c"]];

applyTransformList(["a"], transforms); // ["a", "b", "c"]
```

| Import | What it is |
| --- | --- |
| `@ballast-js/core/transforms` | `Transform`, `TransformList`, `applyTransformList` and `joinTransforms` |
| `@ballast-js/core/plugin` | `defineBallast`, and the types of a plugin and its factories |
| `@ballast-js/core/client` | `AppClientOptions`, for `appClient` |
| `@ballast-js/core/server` | `AppServerOptions` and what `appServer` builds |
| `@ballast-js/core/sst` | `SstAppInfraTransforms`, for `sstAppInfra` |
| `@ballast-js/core/sweeps` | `sweepResourceName`, which `@ballast-js/jobs/sweeps` also exports |
| `@ballast-js/core/needs` | What plugins need from a deploy. Internal: it may change in any release |
| `@ballast-js/core/vite` | `ViteTransforms`, for `ballast` |
| `@ballast-js/core/errors` | `ErrorReporter`, `ErrorAdapter` and related types |
