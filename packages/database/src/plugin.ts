import type { BallastPlugin } from "@ballast-js/core/plugin";

/** For `ballast.config.ts`: sets up the server build so database queries can be traced */
export function database(): BallastPlugin {
  return {
    name: "database",
    vite: { module: "@ballast-js/database/vite" },
  };
}
