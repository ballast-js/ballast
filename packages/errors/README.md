# @ballast-js/errors

Error reporting behind one small interface, so that shared code doesn't name a tracker. Errors only: tracing and
performance stay with the tracker's own SDK, which each app initializes itself.

| Import | What it is |
| --- | --- |
| `@ballast-js/errors` | `createErrorReporter`, `consoleAdapter`, `testAdapter` and the `ErrorAdapter` interface |
| `@ballast-js/errors/react-router` | `reactRouterErrors`, the error exports for `entry.server.tsx`. `react-router` 8 |
| `@ballast-js/errors/sentry` | `sentryAdapter`, for whichever Sentry SDK a process uses. The package depends on none |
| `@ballast-js/errors/sentry/sourcemaps` | `uploadSourceMaps`, for build and deploy steps. Needs `@sentry/cli` 4 |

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
