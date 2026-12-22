import { reactRouterErrors } from "@ballast-js/errors/react-router";

import { createHandleRequest } from "./handleRequest.js";
import { applyTransformList } from "@ballast-js/core/transforms";
import type { AppServer, AppServerOptions } from "@ballast-js/core/server";

/**
 * Everything `entry.server.tsx` needs, in one call:
 *
 * ```tsx
 * const server = appServer({ errors });
 * export const { handleError, instrumentations, streamTimeout } = server;
 * export default server.handleRequest;
 * ```
 *
 * Take all three named exports (React Router reads them by name). `instrumentations` is what holds each response until
 * the error report is sent, before a Lambda can freeze.
 *
 * `transforms` adjust what this builds. With a `ballast.config.ts`, pass the ones
 * from `virtual:ballast/server`, which is how to report to Sentry (see `@ballast-js/errors/sentry/plugin`).
 */
export function appServer({
  errors,
  streamTimeout = 5_000,
  transforms,
}: AppServerOptions): AppServer {
  const { handleError, instrumentations } = reactRouterErrors(
    applyTransformList(errors, transforms?.errorReporter),
    applyTransformList({}, transforms?.reactRouterErrorsOptions),
  );

  const handleRequest = createHandleRequest(
    applyTransformList(
      {
        streamTimeout,
      },
      transforms?.handleRequestOptions,
    ),
  );

  return applyTransformList(
    {
      handleError,
      instrumentations,
      streamTimeout,
      handleRequest,
    },
    transforms?.appServer,
  );
}
