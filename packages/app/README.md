# @ballast-js/app

Wires an app's Ballast packages together. One call in `sst.config.ts` creates the migrator, the web app and, if the app has them, the jobs queue and scheduled sweeps, and applies the rules that tie them together once, so each app doesn't re-implement them:

- everything that runs app code waits for the migrator
- every function gets the same environment, links and permissions
- secrets are linked to the web app's server function alone
- each package says what it needs: `jobs` adds the queue URL and permission to send to it, `mail` the SES permissions, `images` the sharp native module (in the job consumer, or the web function if there are no jobs)

| Import | What it is |
| --- | --- |
| `@ballast-js/app/sst` | For `sst.config.ts`: `appInfra` |
| `@ballast-js/app/server` | For `entry.server.tsx`: `appServer` |
| `@ballast-js/app/client` | For `entry.client.tsx`: `appClient` |
| `@ballast-js/app/vite` | For `vite.config.ts`: `ballast` |
| `@ballast-js/app/config` | For `ballast.config.ts`: `defineBallast` |

```ts
// sst.config.ts, inside run()
const { appInfra } = await import("@ballast-js/app/sst");
const { manifest } = await import("./app/config/manifest");

const app = await appInfra({
  manifest,
  values: { SENTRY_DSN: dsn, AWS_S3_BUCKET: uploadsBucket.name },
  links: [uploadsBucket],
  mail: true,
  migrator: { handler: "app/handlers/migrate.handler" },
  web: { name: "MyApp", args: { domain: { name: "example.com", dns: sst.cloudflare.dns() } } },
});
```

Every part is optional, and an app only needs the Ballast packages for the parts it uses (`@ballast-js/jobs` for `jobs` and `sweeps`, for example). Like the other `sst` modules it is TypeScript source that only the app can type-check, and it creates plain resources, not a Pulumi component, so adopting it in a deployed app replaces nothing.

What stays in the app: the bucket, domains, and anything specific to it, passed as `links`, `environment`, `copyFiles`, `web.args` and each function's `function` extras.

## The Vite config

```ts
// vite.config.ts
import { ballast } from "@ballast-js/app/vite";
import { databaseAppViteOptionsTransform } from "@ballast-js/database/vite";

export default defineConfig({ plugins: [ballast(databaseAppViteOptionsTransform({})), reactRouter()] });
```

`ballast` makes the production server build bundle the packages you list in `bundle`, rather than leaving them to be loaded from `node_modules`. It leaves `vite dev` alone. `databaseAppViteOptionsTransform` adds `drizzle-orm` to that list, which you need if you want database queries to show up as spans (see [the `@ballast-js/database` README](../database/README.md#tracing-queries)).

### The Ballast config

`ballast()` also reads `ballast.config.ts`, if the app has one (pass `configFile` to keep it somewhere else). It lists plugins, which say where their transforms are:

```ts
// ballast.config.ts
import { defineBallast } from "@ballast-js/app/config";
import { manifest } from "./app/config/manifest";

export default defineBallast({
  manifest,
  plugins: [{ name: "mine", server: { module: "./app/plugins/server.ts" } }],
});
```

A module's default export is a function that returns transform lists (`ServerPluginFactory`, for the one above). `ballast()` joins the plugins' lists in order, as two modules to pass to `appClient` and `appServer`:

```ts
// app/entry.server.tsx
import transforms from "virtual:ballast/server";

const server = appServer({ errors, transforms });
```

Add `@ballast-js/app/virtual` to `types` in your `tsconfig.json` so TypeScript knows about them. `appInfra` takes the config in place of `manifest`:

```ts
// sst.config.ts, inside run()
const { default: config } = await import("./ballast.config");
const app = await appInfra({ config, values, migrator, web });
```

It takes the manifest from there, and runs the plugins' `infra` transforms before any passed in `transforms`. Those modules are loaded with `vite` as `sst.config.ts` runs, so SST's globals (`$app`, `sst`, `aws`) aren't available in them: transforms are told the `stage`.

## The React Router entry files

```tsx
// app/entry.server.tsx
const server = appServer({ errors });
export const { handleError, instrumentations, streamTimeout } = server; // React Router reads these by name
export default server.handleRequest;

// app/entry.client.tsx
appClient().hydrate();
```

`appServer` reports what React Router catches, holds each response until the report is sent, and provides React Router's streaming `handleRequest`. `appClient` hydrates. They need `@ballast-js/errors`, `react`, `react-dom`, `react-router`, `@react-router/node` and `isbot`.

## Transforms

`appInfra`, `appServer` and `appClient` don't know about any particular error tracker (or anything else optional). Instead, they take **transforms**: functions that get something the app is about to use, and return what it should use instead. They run in order, so each one gets what the one before it returned.

| Options of | Transform lists |
| --- | --- |
| `appInfra` | `environment` and `webBuildEnvironment` (both are also told the `stage`), `function`, `webServer` |
| `appServer` | `appServer`, `errorReporter`, `handleRequestOptions`, `reactRouterErrorsOptions` |
| `appClient` | `onError`, `instrumentations` |

For example, to give every function one more environment variable:

```ts
appInfra({
  // ...
  transforms: { environment: [(env, { stage }) => ({ ...env, LOG_LEVEL: stage === "production" ? "info" : "debug" })] },
});
```

To replace the request handler, add an `appServer` transform that returns the server with your own `handleRequest`:

```ts
appServer({
  errors,
  transforms: { appServer: [(server) => ({ ...server, handleRequest: myHandleRequest })] },
});
```

## Sentry

`@ballast-js/errors` has a transform for each of the three, which takes your options and returns them with Sentry's transforms added after any you already have:

```ts
// sst.config.ts, inside run()
const { sentryAppInfraTransform } = await import("@ballast-js/errors/sentry/sst");
const withSentry = await sentryAppInfraTransform({ browserDsn: dsn });
const app = await appInfra(withSentry({ manifest, values, migrator, web }));
```

```tsx
// app/entry.server.tsx
const server = appServer(
  sentryAppServerOptionsTransform({
    sdk: Sentry,
    init: env.SENTRY_DSN ? { dsn: env.SENTRY_DSN, tracesSampleRate: 1 } : undefined,
    tracing: true,
  })({ errors }),
);

// app/entry.client.tsx
appClient(sentryAppClientOptionsTransform({ sdk: Sentry, env: import.meta.env, tracing: true })({})).hydrate();
```

If you're also replacing the request handler, pass your transform in to the Sentry one (rather than adding it afterwards), so that yours is the handler Sentry wraps. See [the `@ballast-js/errors` README](../errors/README.md#sentry-in-a-ballast-app) for what you get, including tracing.
