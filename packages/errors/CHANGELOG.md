# @ballast-js/errors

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
