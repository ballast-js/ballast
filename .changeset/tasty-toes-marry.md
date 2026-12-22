---
"@ballast-js/app": minor
"@ballast-js/core": minor
"@ballast-js/database": minor
"@ballast-js/errors": minor
---

Create an initialization plugin system ("transforms") for Ballast apps. Use this system to move all Sentry-specific code into the errors package.

**Breaking changes**

- `@ballast-js/app`: `appServer`, `appClient` and `appInfra` no longer take a `sentry` option, and `appServer` no longer takes `handleRequest`. They take `transforms` instead, which are functions that adjust what the app builds. To replace the request handler, add an `appServer` transform that returns the server with your own `handleRequest`, ahead of the Sentry one so that it's the one Sentry wraps.
- `@ballast-js/app`: `appVite` is renamed to `ballast`, and it no longer bundles `drizzle-orm` by itself. Without it, database queries silently stop showing up as spans in Sentry, so apps that use drizzle should change `appVite()` to `ballast(databaseAppViteOptionsTransform({}))`, from `@ballast-js/database/vite`.
- `@ballast-js/errors`: the Sentry integration for apps is now in `@ballast-js/errors/sentry/client` (`sentryAppClientOptionsTransform`), `@ballast-js/errors/sentry/server` (`sentryAppServerOptionsTransform`) and `@ballast-js/errors/sentry/sst` (`sentryAppInfraTransform`). `sentryAdapter` stays in `@ballast-js/errors/sentry`, and `uploadSourceMaps` stays in `@ballast-js/errors/sentry/sourcemaps`.

To upgrade, wrap the options in the matching transform:

```ts
// before
appServer({ errors, sentry: { sdk: Sentry, init, tracing: true } });

// after
appServer(sentryAppServerOptionsTransform({ sdk: Sentry, init, tracing: true })({ errors }));
```

`appClient` works the same way with `sentryAppClientOptionsTransform({ sdk: Sentry, env: import.meta.env })({})`, and in `sst.config.ts`, `appInfra` takes `sentry: { browserDsn }` through `(await sentryAppInfraTransform({ browserDsn }))({ ...options })`.

**New**

- `@ballast-js/core` is a new package for the types and helpers the other packages share, such as `applyTransformList`.
