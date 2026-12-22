import type { VitePluginFactory } from "@ballast-js/core/plugin";

/**
 * Packages the server build has to bundle for `drizzle-orm` queries to be instrumented.
 *
 * A build-time instrumentation, such as Sentry's, only reaches code that goes through the build. `pg` is only imported by
 * `drizzle-orm/node-postgres`, and Vite leaves that external, so `pg` never gets instrumented and a query records no
 * span. Bundling `drizzle-orm` pulls `pg` in with it.
 */
const BUNDLED = ["drizzle-orm"];

/** The `database()` plugin's transforms for `ballast()` in `vite.config.ts` */
const databaseVitePlugin: VitePluginFactory = () => ({
  bundle: [(list) => [...list, ...BUNDLED]],
});

export default databaseVitePlugin;
