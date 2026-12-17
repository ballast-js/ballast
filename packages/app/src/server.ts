import type { PassThrough, Writable } from "node:stream";

import type { ErrorReporter } from "@ballast-js/errors";
import { reactRouterErrors } from "@ballast-js/errors/react-router";
import { sentryAdapter, type SentrySdk } from "@ballast-js/errors/sentry";

import type { EntryContext, RouterContextProvider, ServerInstrumentation } from "react-router";

import { createHandleRequest } from "./handleRequest.js";

/** The part of a Sentry SDK that `appServer` uses. `import * as Sentry from "@sentry/react-router"` has all of it. */
export type SentryServerSdk = SentrySdk & {
  init(options: any): unknown;
  captureException(error: unknown, hint?: { mechanism?: { type: string; handled: boolean } }): unknown;
};

type HandleRequest = ReturnType<typeof createHandleRequest>;

/** What `sentry.tracing` uses. `import * as Sentry from "@sentry/react-router"` has all of it. */
export type SentryTracingSdk = {
  createSentryServerInstrumentation(options?: { captureErrors?: boolean }): ServerInstrumentation;
  /** Puts the trace's ID in the page, so the browser's trace continues the server's */
  getMetaTagTransformer(body: PassThrough): Writable;
  wrapSentryHandleRequest(
    handleRequest: (
      request: Request,
      responseStatusCode: number,
      responseHeaders: Headers,
      routerContext: EntryContext,
    ) => Promise<Response>,
  ): (
    request: Request,
    responseStatusCode: number,
    responseHeaders: Headers,
    routerContext: EntryContext,
    loadContext: RouterContextProvider,
  ) => Promise<unknown>;
};

export type AppServerOptions = {
  /** The app's error reporter, which Sentry is added to */
  errors: ErrorReporter & { use(adapter: ReturnType<typeof sentryAdapter>): unknown };
  sentry?: {
    /**
     * The SDK, from the app's own dependencies: it must be the one instance the rest of the app uses, so Ballast doesn't
     * bring one.
     */
    sdk: SentryServerSdk & Partial<SentryTracingSdk>;
    /**
     * Start Sentry with these options, and report to it. Leave it `undefined` where nothing should be sent (development,
     * tests, a stage with no DSN): errors then go to whatever `errors` already uses.
     */
    init?: Record<string, unknown>;
    /**
     * Trace requests: React Router's loaders, actions and middleware as spans, the page's trace linked to the browser's, and
     * the request handler wrapped. Off by default, as it sends Sentry a transaction for every request (give `init` a
     * `tracesSampleRate` to say how many).
     *
     * It uses React Router's instrumentation API, not Node's HTTP hooks, which a Lambda doesn't go through. Errors in
     * loaders and actions are reported by `handleError`, so they aren't reported again here. Pair it with
     * `appClient`'s `tracing`.
     */
    tracing?: boolean;
  };
  /** The longest React Router waits for slow data while streaming. React Router reads it from the entry module's exports. */
  streamTimeout?: number;
  /** Used instead of the default streaming request handler */
  handleRequest?: HandleRequest;
};

function tracingSdk(sdk: Partial<SentryTracingSdk>): SentryTracingSdk {
  const { createSentryServerInstrumentation, getMetaTagTransformer, wrapSentryHandleRequest } = sdk;
  if (!createSentryServerInstrumentation || !getMetaTagTransformer || !wrapSentryHandleRequest) {
    throw new Error("sentry.tracing needs an SDK with createSentryServerInstrumentation, getMetaTagTransformer and wrapSentryHandleRequest, such as @sentry/react-router");
  }
  return { createSentryServerInstrumentation, getMetaTagTransformer, wrapSentryHandleRequest };
}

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
export function appServer({ errors, sentry, streamTimeout = 5_000, handleRequest }: AppServerOptions) {
  if (sentry?.init) {
    sentry.sdk.init(sentry.init);
    errors.use(sentryAdapter(sentry.sdk));
  }

  const { handleError, instrumentations } = reactRouterErrors(errors, {
    // Sentry directly, not errors.report: marking the error unhandled is particular to Sentry.
    report: sentry
      ? (error) => sentry.sdk.captureException(error, { mechanism: { type: "react-router", handled: false } })
      : undefined,
  });

  const tracing = sentry?.tracing ? tracingSdk(sentry.sdk) : undefined;
  const baseHandleRequest =
    handleRequest ??
    createHandleRequest({ streamTimeout, intercept: tracing && ((body) => tracing.getMetaTagTransformer(body)) });

  return {
    handleError,
    // The wait for reports comes first, so that it's outermost and the request's span has ended by the time it flushes
    instrumentations: tracing
      ? [...instrumentations, tracing.createSentryServerInstrumentation({ captureErrors: false })]
      : instrumentations,
    streamTimeout,
    handleRequest: tracing ? tracing.wrapSentryHandleRequest(baseHandleRequest) : baseHandleRequest,
  };
}
