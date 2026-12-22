import type { BallastPlugin } from "@ballast-js/core/plugin";

/** For `ballast.config.ts`: the app sends mail through SES, so `appInfra` gives every function permission to */
export function mail(): BallastPlugin {
  return { name: "mail", infra: { module: "@ballast-js/mail/sst" } };
}
