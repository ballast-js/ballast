import type { VitePluginFactory } from "@ballast-js/core/plugin";

/**
 * Packages the server build has to bundle for `drizzle-orm` queries to be instrumented.
 *
 * A build-time instrumentation, such as Sentry's, only reaches code that goes through the build. `pg` is only imported by
 * `drizzle-orm/node-postgres`, and Vite leaves that external, so `pg` never gets instrumented and a query records no
 * span. Bundling `drizzle-orm` pulls `pg` in with it. This package is bundled for the same reason: `createPgPool` imports
 * `pg` too, and a pool from a copy loaded from `node_modules` would go untraced.
 */
const BUNDLED = ["drizzle-orm", "@ballast-js/database"];

/** The `pgDatabase()` plugin's transforms for `ballast()` in `vite.config.ts` */
const databaseVitePlugin: VitePluginFactory = () => ({
  bundle: [(list) => [...list, ...BUNDLED]],
});

export default databaseVitePlugin;
