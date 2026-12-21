/**
 * Packages the server build has to bundle for `drizzle-orm` queries to be instrumented.
 *
 * A build-time instrumentation, such as Sentry's, only reaches code that goes through the build. `pg` is only imported by
 * `drizzle-orm/node-postgres`, and Vite leaves that external, so `pg` never gets instrumented and a query records no
 * span. Bundling `drizzle-orm` pulls `pg` in with it.
 */
const BUNDLED = ["drizzle-orm"];

/**
 * For `appVite` in `vite.config.ts`: returns its options with what drizzle needs bundled added to `bundle`.
 *
 * ```ts
 * import { appVite } from "@ballast-js/app/vite";
 * import { databaseAppViteOptionsTransform } from "@ballast-js/database/vite";
 *
 * export default defineConfig({ plugins: [appVite(databaseAppViteOptionsTransform({})), reactRouter()] });
 * ```
 */
export function databaseAppViteOptionsTransform<
  T extends object & { bundle?: string[] },
>(options: T): T {
  return { ...options, bundle: [...(options.bundle ?? []), ...BUNDLED] };
}
