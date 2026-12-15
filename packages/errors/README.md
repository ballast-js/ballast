# @ballast-js/errors

Error reporting behind one small interface, so that shared code doesn't name a tracker. Errors only: tracing and
performance stay with the tracker's own SDK, which each app initializes itself.

| Import | What it is |
| --- | --- |
| `@ballast-js/errors` | `createErrorReporter`, `consoleAdapter`, `testAdapter` and the `ErrorAdapter` interface |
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
