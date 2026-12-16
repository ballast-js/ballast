import { isRouteErrorResponse, type ServerInstrumentation } from "react-router";

import type { ErrorReporter } from "./index.js";

export type ReactRouterErrorsOptions = {
  /**
   * How to report an error React Router caught. The default is `errors.report(error)`. Pass your own to say more, such
   * as that Sentry should count it as unhandled. It must only queue the report; the wait is taken care of.
   */
  report?: (error: unknown, args: { request: Request }) => void;
  /** The longest a response is held while reports are sent. */
  flushTimeoutMs?: number;
};

/** Requests for things that aren't there (404, or 405 for the wrong method) aren't bugs */
function isRoutine(error: unknown): boolean {
  return (
    isRouteErrorResponse(error) &&
    (error.status === 404 || error.status === 405)
  );
}

/**
 * Wraps a tracker's handler for the browser's `onError`, so that it skips what `reactRouterErrors` skips on the server:
 *
 * ```tsx
 * <HydratedRouter onError={skipRoutineErrors(sentryOnError)} />
 * ```
 */
export function skipRoutineErrors<TArgs extends unknown[]>(
  report: (error: unknown, ...args: TArgs) => void,
): (error: unknown, ...args: TArgs) => void {
  return (error, ...args) => {
    if (!isRoutine(error)) report(error, ...args);
  };
}

export type ReactRouterErrors = {
  handleError: (error: unknown, args: { request: Request }) => void;
  instrumentations: ServerInstrumentation[];
};

/**
 * The two exports `entry.server.tsx` needs to report a React Router server's errors. Take both:
 *
 * ```ts
 * export const { handleError, instrumentations } = reactRouterErrors(errors);
 * ```
 *
 * React Router doesn't wait for `handleError`, and a Lambda can freeze as soon as it has a response, before the report
 * is sent. `instrumentations` wraps every request (page loads, data requests and resource routes) and waits for queued
 * reports before the response is returned.
 */
export function reactRouterErrors(
  errors: ErrorReporter,
  options: ReactRouterErrorsOptions = {},
): ReactRouterErrors {
  const { report = (error) => errors.report(error), flushTimeoutMs = 2000 } =
    options;

  return {
    handleError(error, args) {
      // Neither are abandoned requests
      if (args.request.signal.aborted || isRoutine(error)) return;

      console.error(error);
      try {
        report(error, args);
      } catch (reportingError) {
        console.error("Error reporting failed:", reportingError);
      }
    },
    instrumentations: [
      {
        handler({ instrument }) {
          instrument({
            async request(handleRequest) {
              // Never rejects: React Router hands back a failed request as a result, not an exception
              await handleRequest();
              await errors.flush(flushTimeoutMs);
            },
          });
        },
      },
    ],
  };
}
