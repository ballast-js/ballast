import type { BallastPlugin } from "@ballast-js/core/plugin";

/** For `ballast.config.ts`: the app sends mail through SES, so `sstAppInfra` gives every function permission to */
export function sesMail(): BallastPlugin {
  return { name: "mail", sstInfra: { module: "@ballast-js/mail/sst" } };
}
