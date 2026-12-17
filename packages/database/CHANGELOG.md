# @ballast-js/database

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

### Minor Changes

- [#12](https://github.com/ballast-js/ballast/pull/12) [`0ed5b7e`](https://github.com/ballast-js/ballast/commit/0ed5b7e7a688cf675386b1c87b0a5c23659d7b25) - **Breaking:** `createMigratorHandler` no longer reads `process.env.DATABASE_URL`. Pass `connectionString` (or
  `poolConfig`, as before): `createMigratorHandler({ connectionString: env.DATABASE_URL })`.

## 0.3.1

### Patch Changes

- [#10](https://github.com/ballast-js/ballast/pull/10) [`be0e4c0`](https://github.com/ballast-js/ballast/commit/be0e4c052350c1bf8a1137f92d14d79b4c85448a) - The packages now share one version number and are released together.

## 0.2.0

### Minor Changes

- [`67bc0eb`](https://github.com/ballast-js/ballast/commit/67bc0eb68f9cdd55815c9f373f2e54994d001e28) - Add `withAdvisoryLock` and `lockAdvisory`, for serializing changes that read before they write with a Postgres advisory lock on a named key.
