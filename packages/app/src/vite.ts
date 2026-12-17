import type { Plugin } from "vite";

/**
 * Packages the server build has to bundle, not leave to load from `node_modules` at runtime.
 *
 * Sentry's build-time instrumentation (which `sentryReactRouter` adds to the Vite build) only reaches code that goes
 * through the build. `pg` is only imported by `drizzle-orm/node-postgres`, and Vite leaves that external, so `pg` never
 * gets instrumented and a query records no span. Bundling `drizzle-orm` pulls `pg` in with it.
 */
const BUNDLED = ["drizzle-orm"];

export type AppViteOptions = {
  /** More packages to bundle into the server build, besides the ones Ballast needs. */
  bundle?: string[];
};

/**
 * For `vite.config.ts`: sets up the server build so what Ballast's packages rely on is in it.
 *
 * ```ts
 * import { appVite } from "@ballast-js/app/vite";
 *
 * export default defineConfig({ plugins: [appVite(), reactRouter(), sentryReactRouter(...)] });
 * ```
 *
 * It changes production builds only, as `sentryReactRouter` does, so `vite dev` is untouched.
 */
export function appVite(options: AppViteOptions = {}): Plugin {
  return {
    name: "ballast-app",
    config(_config, { command }) {
      if (command !== "build") return;
      return { ssr: { noExternal: [...BUNDLED, ...(options.bundle ?? [])] } };
    },
  };
}
