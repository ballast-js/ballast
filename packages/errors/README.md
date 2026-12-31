# @ballast-js/errors

Error reporting behind one small interface, so that shared code doesn't name a tracker. The interface is for errors
only. Tracing and performance stay with the tracker's own SDK (though the Sentry integration for Ballast apps, below,
can turn tracing on for you).

| Import | What it is |
| --- | --- |
| `@ballast-js/errors` | `createErrorReporter`, `consoleAdapter`, `testAdapter` and the `ErrorAdapter` interface |
| `@ballast-js/errors/react-router` | `reactRouterErrors`, the error exports for `entry.server.tsx`. `react-router` 8 |
| `@ballast-js/errors/sentry` | `sentryAdapter`, for whichever Sentry SDK a process uses. The package depends on none |
| `@ballast-js/errors/sentry/sourcemaps` | `uploadSourceMaps`, for build and deploy steps. Needs `@sentry/cli` 4 |
| `@ballast-js/errors/sentry/plugin` | `sentry()`, the plugin for a [Ballast app](#sentry-in-a-ballast-app). Uploading source maps needs `@sentry/cli` 4 |

## Report

```ts
// app/errors.ts
import { createErrorReporter } from "@ballast-js/errors";
export const errors = createErrorReporter(); // logs to the console until told otherwise
```

```ts
errors.report(error, { tags: { area: "billing" } });
errors.message("3 records skipped", { level: "warning", extra: { ids } });
```

## Choose a tracker in each process

A web app and its Lambdas often use different SDKs for one tracker, so each says which at startup:

```ts
import * as Sentry from "@sentry/aws-serverless";
import { sentryAdapter } from "@ballast-js/errors/sentry";

if (process.env.SENTRY_DSN) {
  Sentry.init({ dsn: process.env.SENTRY_DSN });
  errors.use(sentryAdapter(Sentry));
}

export const handler = errors.wrap(consumer); // report, flush, rethrow
```

`wrap` uses Sentry's own Lambda wrapper when the SDK has one, which also reports invocations about to time out.

## React Router

```ts
// app/entry.server.tsx
import { reactRouterErrors } from "@ballast-js/errors/react-router";

export const { handleError, instrumentations } = reactRouterErrors(errors);
```

Take both. React Router doesn't wait for `handleError`, and a Lambda can freeze as soon as it has a response, so a
report queued there may never be sent. `instrumentations` wraps every request (page loads, data requests and resource
routes) and waits for queued reports before the response is returned. Waiting in `handleRequest` isn't enough: it only
runs for page loads.

It skips abandoned requests, 404s and 405s. To say more to your tracker, pass `report`:

```ts
reactRouterErrors(errors, {
  report: (error) => Sentry.captureException(error, { mechanism: { type: "react-router", handled: false } }),
});
```

In the browser, `skipRoutineErrors` applies the same rule to a tracker's own handler. Pass it in
`entry.client.tsx`, or errors caught by error boundaries are never reported:

```tsx
import { skipRoutineErrors } from "@ballast-js/errors/react-router";
import { sentryOnError } from "@sentry/react-router";

<HydratedRouter onError={skipRoutineErrors(sentryOnError)} />
```

The wait happens after every request, for at most `flushTimeoutMs` (2 seconds). It doesn't cover an error thrown while
a page is still streaming, after its response was returned.

## With `@ballast-js/jobs`

```ts
createJobQueue({
  // ...
  onError: (error, { jobName, source }) =>
    errors.report(error, { tags: { job: jobName ?? "unknown", source } }),
});

createDefineSweep({
  onError: async (error) => {
    errors.report(error);
    await errors.flush(); // before the Lambda freezes
  },
});
```

## Source maps

```ts
// in sst.config.ts, on each Lambda
hook: {
  postbuild: async (dir) => {
    const { uploadSourceMaps } = await import("@ballast-js/errors/sentry/sourcemaps");
    await uploadSourceMaps(dir);
  },
},
```

It injects debug IDs, uploads if `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and `SENTRY_PROJECT` are set, and deletes the
`.map` files. It doesn't wait for Sentry to process an upload. Pass `createRelease` to the step that runs first and `finalizeRelease` to the one that runs last.

## Sentry in a Ballast app

If your app uses [`@ballast-js/app`](../app/README.md), add the `sentry()` plugin to its Ballast config:

```ts
// ballast.config.ts
import { defineBallast } from "@ballast-js/app/config";
import { sentry } from "@ballast-js/errors/sentry/plugin";
import { manifest } from "./app/config/manifest";

export default defineBallast({
  manifest,
  plugins: [
    sentry({
      client: "./app/sentry.client",
      server: "./app/sentry.server",
      lambda: "./app/sentry.lambda",
      browserDsn: "SENTRY_DSN",
    }),
  ],
});
```

`client`, `server` and `lambda` are your own files, since the SDK and its settings only exist in the running app:

```ts
// app/sentry.server.ts
import * as Sentry from "@sentry/react-router";
import type { SentryServerEntryOption } from "@ballast-js/errors/sentry/server";
import { env } from "./env";

export default {
  sdk: Sentry,
  init: env.SENTRY_DSN ? { dsn: env.SENTRY_DSN, tracesSampleRate: 1 } : undefined,
  tracing: true, // see Tracing below
} satisfies SentryServerEntryOption;
```

```ts
// app/sentry.client.ts
import * as Sentry from "@sentry/react-router";
import type { SentryAppClientOptions } from "@ballast-js/errors/sentry/client";

export default { sdk: Sentry, env: import.meta.env, tracing: true } satisfies SentryAppClientOptions;
```

```ts
// app/sentry.lambda.ts: for functions whose handlers sstAppInfra generates, such as the jobs consumer
import * as Sentry from "@sentry/aws-serverless";
import type { SentryLambdaOptions } from "@ballast-js/errors/sentry/lambda";
import { errors } from "./errors";

const dsn = process.env.SENTRY_DSN;

export default {
  sdk: Sentry,
  init: dsn ? { dsn, tracesSampleRate: 1 } : undefined,
  errors,
} satisfies SentryLambdaOptions;
```

Then use the config in `vite.config.ts`, both entry files and `sst.config.ts`, as
[the `@ballast-js/app` README](../app/README.md#the-ballast-config) shows.

What you get:

- **Infrastructure:** every function gets `SENTRY_ENVIRONMENT` (the stage) and `SENTRY_RELEASE`, source maps are
  uploaded for every bundle, and the web function alone finalizes the release. `browserDsn` is the *name* of the
  setting that holds the browser's DSN, which is built into the web app with the stage and release. It has to be a
  `deployed` or `variable` setting, not a `secret`.
- **Lambda:** starts Sentry (when given `init`), points your `errors` at it, and wraps generated handlers.
- **Traces from Lambdas:** with `@sentry/aws-serverless`, each invocation of a generated handler gets a span, and its Postgres queries get spans under it. The queries need Sentry's instrumentation added as the function is bundled, which `sentry()` does through SST's `nodejs.plugins`. A function with `nodejs.plugins` of its own goes without it. How many invocations are sent is up to `tracesSampleRate` in your `lambda` file's `init`; leave it out for errors alone.
- **Server:** starts Sentry (when given `init`), and reports what React Router catches as unhandled.
- **In a Lambda:** the server and the functions start Sentry with `enableRuntimeChannelInjection: false`, since it can't hook libraries in a bundle and warns about trying. Set it in `init` to override.
- **Browser:** starts Sentry from the `VITE_SENTRY_*` settings before hydrating, and skips routine errors (404s).

The Sentry SDK is your app's own, passed in, so there's only one instance.

### Tracing

The recommended setup is `tracing` on in both files (as above) and the `pgDatabase()` plugin in the config. Together they give you, in Sentry:

- a trace per request, with the page load, the server's loaders, actions and middleware, and the browser's later data requests all linked: a client-side navigation continues the browser's trace on the server
- every database query under the loader or middleware that ran it, with its statement (parameterized: `$1`, not the values) and the time spent connecting

Rotator runs this in production on a Lambda. Without the database plugin everything but the database spans still works (see [the `@ballast-js/database` README](../database/README.md#tracing-queries)).

Pick how many transactions to send with `tracesSampleRate` in `init` (server) and `tracing: { tracesSampleRate }` (browser; `true` is 1.0). Every request is a transaction, so lower it for a busy app. It's off unless set, so an app that wants no transactions leaves `tracing` out.

What it does: server side it adds Sentry's React Router instrumentation (loader, action and middleware spans), pipes the page through the trace meta tag transformer so the browser continues the server's trace, wraps the request handler, and starts each request on a trace of its own in its own scope (a Lambda handler doesn't, so without it every request in a warm Lambda shares one trace ID), continuing the trace of a request that arrives with `sentry-trace` and `baggage` headers. Browser side it adds `reactRouterTracingIntegration` and the matching client instrumentation. It uses React Router's instrumentation API, not Node's HTTP hooks (which a Lambda doesn't go through), so there's no `instrument.server.mjs` and no `--import`: Sentry starts when `appServer` runs, which is when the entry module loads. Errors in loaders and actions are reported by `handleError` and `onError` only, so Sentry's own error capture is turned off to avoid reporting them twice. Replay and other browser integrations go in `init.integrations`.

What Sentry collects is the app's choice, and by default it is a lot: Sentry 11 collects more than 10 did, including the bound parameters and returned data of database queries (`dataCollection.databaseQueryData` defaults to `true`; the statement itself is always parameterized). Set `dataCollection` in `init` to keep personal data out of spans and events, for example `databaseQueryData: false`, `httpBodies: []` and `cookies: false`, as Rotator does.
