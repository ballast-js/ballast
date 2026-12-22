import type { BallastPlugin } from "@ballast-js/core/plugin";

/** For `ballast.config.ts`: the app makes image variants, so `appInfra` installs sharp where they're made */
export function images(): BallastPlugin {
  return { name: "images", infra: { module: "@ballast-js/attachments/sst" } };
}
