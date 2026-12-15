---
"@ballast-js/errors": patch
---

Fix source map uploads failing with "Cannot find module" when a bundler bundles the module, as SST does with
`sst.config.ts`. You can import `@ballast-js/errors/sentry/sourcemaps` there directly.
