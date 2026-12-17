# @ballast-js/app

Wires an app's Ballast packages together. One call in `sst.config.ts` creates the migrator, the web app and, if the app has them, the jobs queue and scheduled sweeps, and applies the rules that tie them together once, so each app doesn't re-implement them:

- everything that runs app code waits for the migrator
- every function gets the same environment, links and permissions
- secrets are linked to the web app's server function alone
- Sentry: stage and release on every function, source maps uploaded for every bundle, the release finalized by the web function only
- each package says what it needs: `jobs` adds the queue URL and permission to send to it, `mail` the SES permissions, `images` the sharp native module (in the job consumer, or the web function if there are no jobs)

| Import | What it is |
| --- | --- |
| `@ballast-js/app/sst` | For `sst.config.ts`: `appInfra` |
| `@ballast-js/app/server` | For `entry.server.tsx`: `appServer` |
| `@ballast-js/app/client` | For `entry.client.tsx`: `appClient` |
| `@ballast-js/app/vite` | For `vite.config.ts`: `appVite` |

```ts
// sst.config.ts, inside run()
const { appInfra } = await import("@ballast-js/app/sst");
const { manifest } = await import("./app/config/manifest");

const app = await appInfra({
  manifest,
  values: { SENTRY_DSN: dsn, AWS_S3_BUCKET: uploadsBucket.name },
  sentry: { browserDsn: dsn },
  links: [uploadsBucket],
  mail: true,
  migrator: { handler: "app/handlers/migrate.handler" },
  web: { name: "MyApp", args: { domain: { name: "example.com", dns: sst.cloudflare.dns() } } },
});
```

Every part is optional, and an app only needs the Ballast packages for the parts it uses (`@ballast-js/jobs` for `jobs` and `sweeps`, `@ballast-js/errors` for `sentry`). Like the other `sst` modules it is TypeScript source that only the app can type-check, and it creates plain resources, not a Pulumi component, so adopting it in a deployed app replaces nothing.

What stays in the app: the bucket, domains, and anything specific to it, passed as `links`, `environment`, `copyFiles`, `web.args` and each function's `function` extras.

## The Vite config

```ts
// vite.config.ts
import { appVite } from "@ballast-js/app/vite";

export default defineConfig({ plugins: [appVite(), reactRouter(), sentryReactRouter(/* ... */)] });
```

`appVite` makes the production server build bundle what Ballast's packages rely on. Today that is `drizzle-orm`, and it is what makes database queries show up as spans in Sentry: `sentryReactRouter` instruments `pg` while the server is built, but only code that goes through the build, and `pg` is only imported by `drizzle-orm/node-postgres`, which Vite otherwise leaves external. Without it, requests have spans and the queries under them don't. Pass `bundle: ["some-package"]` for others the app needs bundled. It leaves `vite dev` alone.

## The React Router entry files

```tsx
// app/entry.server.tsx
const server = appServer({
  errors,
  sentry: {
    sdk: Sentry,
    init: env.SENTRY_DSN ? { dsn: env.SENTRY_DSN, tracesSampleRate: 1 } : undefined,
    tracing: true, // see Tracing below
  },
});
export const { handleError, instrumentations, streamTimeout } = server; // React Router reads these by name
export default server.handleRequest;

// app/entry.client.tsx
appClient({ sentry: { sdk: Sentry, env: import.meta.env, tracing: true } }).hydrate();
```

`appServer` starts Sentry (when given `init`), reports what React Router catches as unhandled, holds each response until the report is sent, and provides React Router's streaming `handleRequest`. `appClient` starts Sentry from the `VITE_SENTRY_*` settings that `appInfra`'s `sentry.browserDsn` builds into the bundle, skips routine errors (404s) and hydrates. The Sentry SDK is the app's own, passed in, so there is one instance. They need `react`, `react-dom`, `react-router`, `@react-router/node` and `isbot`, which an app has already.

### Tracing

The recommended setup is tracing on in both entry points (as above) and `appVite()` in `vite.config.ts`. Together they give you, in Sentry:

- a trace per request, with the page load, the server's loaders, actions and middleware, and the browser's later data requests all linked: a client-side navigation continues the browser's trace on the server
- every database query under the loader or middleware that ran it, with its statement (parameterized: `$1`, not the values) and the time spent connecting

Rotator runs this in production on a Lambda. Without `appVite()` everything but the database spans still works.

Pick how many transactions to send with `tracesSampleRate` in `init` (server) and `tracing: { tracesSampleRate }` (browser; `true` is 1.0). Every request is a transaction, so lower it for a busy app. It's off unless set, so an app that wants no transactions leaves `tracing` out.

What it does: server side it adds Sentry's React Router instrumentation (loader, action and middleware spans), pipes the page through the trace meta tag transformer so the browser continues the server's trace, wraps the request handler, and starts each request on a trace of its own in its own scope (a Lambda handler doesn't, so without it every request in a warm Lambda shares one trace ID), continuing the trace of a request that arrives with `sentry-trace` and `baggage` headers. Browser side it adds `reactRouterTracingIntegration` and the matching client instrumentation. It uses React Router's instrumentation API, not Node's HTTP hooks (which a Lambda doesn't go through), so there's no `instrument.server.mjs` and no `--import`: `appServer` starts Sentry when the entry module loads. Errors in loaders and actions are reported by `handleError` and `onError` only, so Sentry's own error capture is turned off to avoid reporting them twice. Replay and other browser integrations go in `init.integrations`.

What Sentry collects is the app's choice, and by default it is a lot: Sentry 11 collects more than 10 did, including the bound parameters and returned data of database queries (`dataCollection.databaseQueryData` defaults to `true`; the statement itself is always parameterized). Set `dataCollection` in `init` to keep personal data out of spans and events, for example `databaseQueryData: false`, `httpBodies: []` and `cookies: false`, as Rotator does.
