# @ballast-js/errors

## 0.6.1

No changes in this release.

## 0.6.0

No changes in this release.

## 0.5.3

No changes in this release.

## 0.5.2

No changes in this release.

## 0.5.1

No changes in this release.

## 0.5.0

No changes in this release.

## 0.4.3

No changes in this release.

## 0.4.2

No changes in this release.

## 0.4.1

No changes in this release.

## 0.4.0

No changes in this release.

## 0.3.1

### Patch Changes

- [#10](https://github.com/ballast-js/ballast/pull/10) [`be0e4c0`](https://github.com/ballast-js/ballast/commit/be0e4c052350c1bf8a1137f92d14d79b4c85448a) - The packages now share one version number and are released together.

## 0.3.0

### Minor Changes

- [#6](https://github.com/ballast-js/ballast/pull/6) [`5e49d61`](https://github.com/ballast-js/ballast/commit/5e49d61019e62d9a05afed100ad78452374592d0) - Add `skipRoutineErrors` to `@ballast-js/errors/react-router`, so the browser's `onError` skips the 404s and 405s the server already skips.

## 0.2.0

### Minor Changes

- [`332b302`](https://github.com/ballast-js/ballast/commit/332b302cb60d2d2edd099bf614ab51ae62ed2a43) - Add `@ballast-js/errors/react-router`: `reactRouterErrors` gives `entry.server.tsx` its `handleError` and `instrumentations`, so that reports are sent before a Lambda can freeze, for every kind of request.

## 0.1.3

### Patch Changes

- [`31220cc`](https://github.com/ballast-js/ballast/commit/31220ccfb06a292f1458e628f1dd6ef9ad6cd5bd) - Fix source map uploads failing with "Cannot find module" when a bundler bundles the module, as SST does with
  `sst.config.ts`. You can import `@ballast-js/errors/sentry/sourcemaps` there directly.

## 0.1.2

### Patch Changes

- [`654b975`](https://github.com/ballast-js/ballast/commit/654b975626819c59fd3fa8b27e5870e87c5e63f6) - `uploadSourceMaps` no longer fails with "outside this session's scope" when uploading with a token.

## 0.1.1

### Patch Changes

- [`42b6968`](https://github.com/ballast-js/ballast/commit/42b6968ac72d37a8ee685c035d7507a2363965dd) - `uploadSourceMaps` no longer waits for Sentry to process an upload, which `@sentry/cli` 4 otherwise does in CI.
