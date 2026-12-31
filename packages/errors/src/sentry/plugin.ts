import type { BallastPlugin } from "@ballast-js/core/plugin";
import type { SentrySstOptions } from "./sst.js";

export type SentryPluginOptions = SentrySstOptions & {
  /** The app file whose default export is `appClient`'s `SentryAppClientOptions`. Without it, the browser has no Sentry. */
  client?: string;
  /** The app file whose default export is `appServer`'s `SentryServerEntryOption`. Without it, nor does the server. */
  server?: string;
  /** The app file whose default export is `SentryLambdaOptions`, for the functions whose handlers are generated */
  lambda?: string;
};

/**
 * For `ballast.config.ts`: reports to Sentry, from the browser, the server and every function `sstAppInfra` creates.
 *
 * ```ts
 * sentry({ client: "./app/sentry.client", server: "./app/sentry.server", browserDsn: "SENTRY_DSN" })
 * ```
 *
 * A plugin that replaces the request handler goes before this one, so that its handler is the one Sentry wraps.
 */
export function sentry({
  client,
  server,
  lambda,
  browserDsn,
}: SentryPluginOptions = {}): BallastPlugin {
  return {
    name: "sentry",
    ...(client
      ? {
          client: {
            module: "@ballast-js/errors/sentry/client",
            options: client,
          },
        }
      : {}),
    ...(server
      ? {
          server: {
            module: "@ballast-js/errors/sentry/server",
            options: server,
          },
        }
      : {}),
    ...(lambda
      ? {
          lambda: {
            module: "@ballast-js/errors/sentry/lambda",
            options: lambda,
          },
        }
      : {}),
    sstInfra: {
      module: "@ballast-js/errors/sentry/sst",
      args: { ...(browserDsn ? { browserDsn } : {}), ...(lambda ? { lambda } : {}) },
    },
  };
}
