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
  /** Gives the code run in it its own scope, so what one request records (tags, breadcrumbs, its trace) isn't shared */
  withIsolationScope<T>(callback: () => T): T;
  /** Continues the trace in these headers, or starts a new one if there are none */
  continueTrace<T>(options: { sentryTrace: string | undefined; baggage: string | undefined }, callback: () => T): T;
  createSentryServerInstrumentation(options?: { captureErrors?: boolean }): ServerInstrumentation;
  /** These four name the request after the route it matched, in full (see `nameByFullPattern`) */
  getActiveSpan(): unknown;
  getRootSpan(span: any): { setAttributes(attributes: Record<string, string>): unknown } | undefined;
  updateSpanName(span: any, name: string): void;
  getCurrentScope(): { setTransactionName(name: string): unknown };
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
     * the request handler wrapped. Recommended. It's off unless set, as it sends Sentry a transaction for every request
     * (give `init` a `tracesSampleRate` to say how many). Add `appVite()` to `vite.config.ts` for database spans.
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

const TRACING_MEMBERS = [
  "withIsolationScope",
  "continueTrace",
  "createSentryServerInstrumentation",
  "getActiveSpan",
  "getRootSpan",
  "updateSpanName",
  "getCurrentScope",
  "getMetaTagTransformer",
  "wrapSentryHandleRequest",
] as const;

function tracingSdk(sdk: Partial<SentryTracingSdk>): SentryTracingSdk {
  const missing = TRACING_MEMBERS.filter((name) => !sdk[name]);
  if (missing.length > 0) {
    throw new Error(`sentry.tracing needs an SDK with ${missing.join(", ")}, such as @sentry/react-router`);
  }
  return sdk as SentryTracingSdk;
}

/**
 * Starts every request on a trace of its own, in a scope of its own.
 *
 * Sentry's instrumentation starts each request's span from the current scope, which on a server is normally one a Node
 * HTTP server integration forks per request. A Lambda handler doesn't go through one, so without this every request
 * in a warm Lambda is given the same trace ID (and shares tags and breadcrumbs). A request that carries `sentry-trace`
 * and `baggage` headers, such as the browser's data requests, continues that trace instead.
 */
function traceEachRequest(tracing: SentryTracingSdk): ServerInstrumentation {
  return {
    handler({ instrument }) {
      instrument({
        async request(handleRequest, { request }) {
          await tracing.withIsolationScope(() =>
            tracing.continueTrace(
              {
                sentryTrace: request.headers.get("sentry-trace") ?? undefined,
                baggage: request.headers.get("baggage") ?? undefined,
              },
              () => handleRequest(),
            ),
          );
        },
      });
    },
  };
}

/** The full pattern of the routes a request matched, such as `/schedules/:scheduleId/shifts` */
function fullRoutePattern(routerContext: EntryContext) {
  const matches = routerContext.staticHandlerContext?.matches;
  if (!matches?.length) return undefined;
  const paths = matches.map((match) => match.route.path).filter((path): path is string => Boolean(path));
  return `/${paths.join("/")}`.replace(/\/\/+/g, "/");
}

/**
 * Names each page request after the route it matched, in full.
 *
 * Sentry's instrumentation names a request from the full pattern React Router gives it, but its wrapper of the request
 * handler then renames a page's request to the last matched route's own `path`, which is only the part after its parent's
 * (`/shifts` for `/schedules/:scheduleId/shifts`). A route in two places in Sentry, one for the page and one for the data
 * requests that follow it, is what that leaves. This puts the full pattern back once the wrapper is done.
 */
function nameByFullPattern(tracing: SentryTracingSdk, handleRequest: ReturnType<SentryTracingSdk["wrapSentryHandleRequest"]>) {
  return async (...args: Parameters<typeof handleRequest>) => {
    try {
      return await handleRequest(...args);
    } finally {
      const [request, , , routerContext] = args;
      const pattern = fullRoutePattern(routerContext);
      const activeSpan = tracing.getActiveSpan();
      const rootSpan = activeSpan ? tracing.getRootSpan(activeSpan) : undefined;
      if (pattern && rootSpan) {
        const name = `${request.method} ${pattern}`;
        tracing.updateSpanName(rootSpan, name);
        tracing.getCurrentScope().setTransactionName(name);
        rootSpan.setAttributes({ "http.route": pattern });
      }
    }
  };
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
    // React Router runs the last instrumentation outermost. So the wait for reports is last, and the request's span has ended
    // by the time it flushes. Next comes the request's own scope and trace, which Sentry's instrumentation, first and so
    // innermost, has to run inside: its request span starts its trace from the current scope.
    instrumentations: tracing
      ? [tracing.createSentryServerInstrumentation({ captureErrors: false }), traceEachRequest(tracing), ...instrumentations]
      : instrumentations,
    streamTimeout,
    handleRequest: tracing ? nameByFullPattern(tracing, tracing.wrapSentryHandleRequest(baseHandleRequest)) : baseHandleRequest,
  };
}
