# @ballast-js/errors

## 0.1.2

### Patch Changes

- [`654b975`](https://github.com/ballast-js/ballast/commit/654b975626819c59fd3fa8b27e5870e87c5e63f6) - `uploadSourceMaps` no longer fails with "outside this session's scope" when uploading with a token.

## 0.1.1

### Patch Changes

- [`42b6968`](https://github.com/ballast-js/ballast/commit/42b6968ac72d37a8ee685c035d7507a2363965dd) - `uploadSourceMaps` no longer waits for Sentry to process an upload, which `@sentry/cli` 4 otherwise does in CI.
