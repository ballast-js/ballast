import type {
  ErrorAdapter,
  ErrorContext,
  LambdaLikeHandler,
} from "@ballast-js/core/errors";

/**
 * The part of a Sentry SDK the adapter uses. Any of them will do (`@sentry/aws-serverless`, `@sentry/react-router`,
 * `@sentry/node`), so this package depends on none.
 */
export type SentrySdk = {
  captureException(error: unknown, context?: ErrorContext): unknown;
  captureMessage(message: string, context?: ErrorContext): unknown;
  flush(timeout?: number): PromiseLike<boolean>;
  /** `@sentry/aws-serverless` has this. */
  wrapHandler?(
    // Each SDK types this with its own Lambda types, which this package doesn't depend on.
    handler: any,
    options?: { captureTimeoutWarning?: boolean },
  ): any;
};

/**
 * Reports to Sentry through the SDK this process uses. `Sentry.init` stays with the app. In a stage with no DSN, keep
 * `consoleAdapter()` instead:
 *
 * ```ts
 * if (dsn) {
 *   Sentry.init({ dsn });
 *   errors.use(sentryAdapter(Sentry));
 * }
 * ```
 */
export function sentryAdapter(sdk: SentrySdk): ErrorAdapter {
  const wrapHandler = sdk.wrapHandler;
  return {
    captureError: (error, context) => {
      sdk.captureException(error, context);
    },
    captureMessage: (message, context) => {
      sdk.captureMessage(message, context);
    },
    flush: async (timeoutMs) => {
      await sdk.flush(timeoutMs);
    },
    // Sentry's own wrapper also flushes, and reports an invocation that's about to time out.
    wrapHandler: wrapHandler
      ? <THandler extends LambdaLikeHandler>(handler: THandler): THandler =>
          wrapHandler(handler, { captureTimeoutWarning: true })
      : undefined,
  };
}
