import type { Plugin } from "vite";

export type BallastViteOptions = {
  /** Packages to bundle into the server build, rather than leave to load from `node_modules` at runtime. */
  bundle?: string[];
};

/**
 * For `vite.config.ts`: sets up what goes into the server build.
 *
 * ```ts
 * import { ballast } from "@ballast-js/app/vite";
 *
 * export default defineConfig({ plugins: [ballast({ bundle: ["some-package"] }), reactRouter()] });
 * ```
 *
 * For drizzle, wrap the options in `databaseAppViteOptionsTransform` from `@ballast-js/database/vite`.
 *
 * It changes production builds only, as `sentryReactRouter` does, so `vite dev` is untouched.
 */
export function ballast(options: BallastViteOptions = {}): Plugin {
  const { bundle = [] } = options;
  return {
    name: "ballast-app",
    config(_config, { command }) {
      if (command !== "build") return;
      return { ssr: { noExternal: bundle } };
    },
  };
}
