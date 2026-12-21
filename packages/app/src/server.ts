import { reactRouterErrors } from "@ballast-js/errors/react-router";

import { createHandleRequest } from "./handleRequest.js";
import { applyTransformList } from "@ballast-js/core/transforms";
import type { AppServer, AppServerOptions } from "@ballast-js/core/server";

/**
 * Everything `entry.server.tsx` needs, in one call:
 *
 * ```tsx
 * const server = appServer({ errors, sentry: { sdk: Sentry, init: dsn ? { dsn } : undefined } });
 * export const { handleError, instrumentations, streamTimeout } = server;
 * export default server.handleRequest;
 * ```
 *
 * Take all three named exports (React Router reads them by name). `instrumentations` is what holds each response until
 * the error report is sent, before a Lambda can freeze.
 *
 * Sentry starts when this runs, which is when the module loads, so it's ready before any request is handled.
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
