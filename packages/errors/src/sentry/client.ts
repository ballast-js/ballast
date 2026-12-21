import type { AppClientOptions } from "@ballast-js/core/client";
import type { Transform } from "@ballast-js/core/transforms";
import type {
  ClientInstrumentation,
  ClientOnErrorFunction,
} from "react-router";
import { skipRoutineErrors } from "../react-router.js";

export type SentryAppClientOptions = {
  /** The SDK, from the app's own dependencies. `import * as Sentry from "@sentry/react-router"` has all of it. */
  sdk: {
    init(options: any): unknown;
    sentryOnError(error: unknown, errorInfo?: any): void;
  } & Partial<{
    reactRouterTracingIntegration(): unknown;
    createSentryClientInstrumentation(options?: {
      captureErrors?: boolean;
    }): ClientInstrumentation;
  }>;
  /**
   * `import.meta.env`, passed in: Vite replaces it in the app's own code, so it's the app that reads it. `sentryAppInfraTransform`'s
   * `browserDsn` builds `VITE_SENTRY_DSN`, `VITE_SENTRY_ENVIRONMENT` and `VITE_SENTRY_RELEASE` into the bundle.
   * With no DSN (development) nothing is sent.
   */
  env: Record<string, unknown>;
  /** More options for `Sentry.init`, such as integrations */
  init?: Record<string, unknown>;
  /**
   * Trace page loads and navigations, continuing the server's trace (see `sentryAppServerOptionsTransform`'s `tracing`). `true` samples every
   * transaction. Replay and other integrations are the app's to add through `init`, as they take its privacy choices.
   */
  tracing?:
    | boolean
    | {
        tracesSampleRate?: number;
        tracePropagationTargets?: (string | RegExp)[];
      };
};

export function sentryClientOnErrorTransform(
  sentry: NonNullable<SentryAppClientOptions>,
): Transform<ClientOnErrorFunction | undefined> {
  return (onError) => {
    const { sdk, env, init: more = {}, tracing } = sentry;
    let tracingOptions: Record<string, unknown> = {};
    if (tracing) {
      if (!sdk.reactRouterTracingIntegration) {
        throw new Error(
          "sentry.tracing needs an SDK with reactRouterTracingIntegration, such as @sentry/react-router",
        );
      }
      const { tracesSampleRate = 1.0, tracePropagationTargets } =
        tracing === true ? {} : tracing;
      tracingOptions = {
        tracesSampleRate,
        ...(tracePropagationTargets ? { tracePropagationTargets } : {}),
      };
    }
    const integrations = [
      ...(tracing ? [sdk.reactRouterTracingIntegration!()] : []),
      ...((more["integrations"] as unknown[]) ?? []),
    ];

    sdk.init({
      dsn: env["VITE_SENTRY_DSN"],
      environment: env["VITE_SENTRY_ENVIRONMENT"],
      release: env["VITE_SENTRY_RELEASE"],
      ...tracingOptions,
      ...more,
      integrations,
    });

    return (error, errorInfo) => {
      if (onError) {
        onError(error, errorInfo);
      }
      skipRoutineErrors(sentry.sdk.sentryOnError)(error, errorInfo);
    };
  };
}

export function sentryClientInstrumentationsTransform(
  sentry: NonNullable<SentryAppClientOptions>,
): Transform<ClientInstrumentation[]> {
  return (instrumentations) => {
    const { sdk, tracing } = sentry;

    if (tracing) {
      if (!sdk.createSentryClientInstrumentation) {
        throw new Error(
          "sentry.tracing needs an SDK with createSentryClientInstrumentation, such as @sentry/react-router",
        );
      }

      // Errors in loaders and actions are reported by `onError`, so they aren't reported again here
      return [
        ...instrumentations,
        sdk.createSentryClientInstrumentation({ captureErrors: false }),
      ];
    } else {
      return instrumentations;
    }
  };
}

export function sentryAppClientOptionsTransform(
  sentry: NonNullable<SentryAppClientOptions>,
): Transform<AppClientOptions> {
  return (opts) => ({
    ...opts,
    transforms: {
      ...opts.transforms,
      instrumentations: [
        ...(opts.transforms?.instrumentations ?? []),
        sentryClientInstrumentationsTransform(sentry),
      ],
      onError: [
        ...(opts.transforms?.onError ?? []),
        sentryClientOnErrorTransform(sentry),
      ],
    },
  });
}
