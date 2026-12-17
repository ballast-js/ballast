import { skipRoutineErrors } from "@ballast-js/errors/react-router";
import { createElement, startTransition, StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import type { ClientInstrumentation } from "react-router";
import { HydratedRouter } from "react-router/dom";

export type AppClientOptions = {
  sentry?: {
    /** The SDK, from the app's own dependencies. `import * as Sentry from "@sentry/react-router"` has all of it. */
    sdk: {
      init(options: any): unknown;
      sentryOnError(error: unknown, errorInfo?: any): void;
    } & Partial<{
      reactRouterTracingIntegration(): unknown;
      createSentryClientInstrumentation(options?: { captureErrors?: boolean }): ClientInstrumentation;
    }>;
    /**
     * `import.meta.env`, passed in: Vite replaces it in the app's own code, so it's the app that reads it. `appInfra`'s
     * `sentry.browserDsn` builds `VITE_SENTRY_DSN`, `VITE_SENTRY_ENVIRONMENT` and `VITE_SENTRY_RELEASE` into the bundle.
     * With no DSN (development) nothing is sent.
     */
    env: Record<string, unknown>;
    /** More options for `Sentry.init`, such as integrations */
    init?: Record<string, unknown>;
    /**
     * Trace page loads and navigations, continuing the server's trace (see `appServer`'s `tracing`). `true` samples every
     * transaction. Replay and other integrations are the app's to add through `init`, as they take its privacy choices.
     */
    tracing?: boolean | { tracesSampleRate?: number; tracePropagationTargets?: (string | RegExp)[] };
  };
};

/**
 * Everything `entry.client.tsx` needs besides the app's own imports:
 *
 * ```tsx
 * appClient({ sentry: { sdk: Sentry, env: import.meta.env } }).hydrate();
 * ```
 *
 * Sentry starts before hydrating, so errors on the first render are reported too, and routine errors (404s) are
 * skipped, as they are on the server.
 */
export function appClient({ sentry }: AppClientOptions = {}) {
  let instrumentations: ClientInstrumentation[] = [];

  if (sentry) {
    const { sdk, env, init: more = {}, tracing } = sentry;
    let tracingOptions: Record<string, unknown> = {};
    if (tracing) {
      if (!sdk.reactRouterTracingIntegration || !sdk.createSentryClientInstrumentation) {
        throw new Error("sentry.tracing needs an SDK with reactRouterTracingIntegration and createSentryClientInstrumentation, such as @sentry/react-router");
      }
      const { tracesSampleRate = 1.0, tracePropagationTargets } = tracing === true ? {} : tracing;
      tracingOptions = { tracesSampleRate, ...(tracePropagationTargets ? { tracePropagationTargets } : {}) };
      // Errors in loaders and actions are reported by `onError`, so they aren't reported again here
      instrumentations = [sdk.createSentryClientInstrumentation({ captureErrors: false })];
    }
    const integrations = [...(tracing ? [sdk.reactRouterTracingIntegration!()] : []), ...((more["integrations"] as unknown[]) ?? [])];

    sdk.init({
      dsn: env["VITE_SENTRY_DSN"],
      environment: env["VITE_SENTRY_ENVIRONMENT"],
      release: env["VITE_SENTRY_RELEASE"],
      ...tracingOptions,
      ...more,
      integrations,
    });
  }

  const onError = sentry ? skipRoutineErrors(sentry.sdk.sentryOnError) : undefined;

  return {
    onError,
    hydrate() {
      startTransition(() => {
        hydrateRoot(
          document,
          createElement(StrictMode, null, createElement(HydratedRouter, { onError, instrumentations })),
        );
      });
    },
  };
}
