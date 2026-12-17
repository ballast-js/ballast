# @ballast-js/app

## 0.5.1

### Patch Changes

- [#27](https://github.com/ballast-js/ballast/pull/27) [`821fa03`](https://github.com/ballast-js/ballast/commit/821fa036b178a64875d4f7180cd56d560778d543) - `@ballast-js/jobs` is now a dependency of `@ballast-js/app`, not an optional peer. `@ballast-js/app/sst` imports its types, and an app without jobs (so without that package installed) failed to type-check `sst.config.ts`.
- Updated dependencies []:
  - @ballast-js/config@0.5.1
  - @ballast-js/database@0.5.1
  - @ballast-js/errors@0.5.1
  - @ballast-js/jobs@0.5.1

## 0.5.0

### Minor Changes

- [#24](https://github.com/ballast-js/ballast/pull/24) [`4069698`](https://github.com/ballast-js/ballast/commit/406969865652f8f89e3d8c2d3c0aa39ef7f5e61b) - New package: `@ballast-js/app/sst`'s `appInfra` creates an app's migrator, web app, jobs queue and sweeps from one description, and applies the rules that tie them together (everything waits for the migrator, every function gets the same settings, secrets linked to the server function alone, Sentry source maps and release).

  `appServer` and `appClient` (`@ballast-js/app/server` and `/client`) do the same for `entry.server.tsx` and `entry.client.tsx`: Sentry setup, error reporting that waits for the report before a Lambda freezes, React Router's streaming request handler, and hydration.

### Patch Changes

- Updated dependencies []:
  - @ballast-js/config@0.5.0
  - @ballast-js/database@0.5.0
  - @ballast-js/errors@0.5.0
  - @ballast-js/jobs@0.5.0
