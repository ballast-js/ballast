import type {
  ErrorAdapter,
  ErrorContext,
  ErrorReporter,
  LambdaLikeHandler,
} from "@ballast-js/core/errors";

/** Logs reports. The default, for development and for stages with no tracker configured. */
export function consoleAdapter(): ErrorAdapter {
  return {
    captureError: (error, context) =>
      console.error("Error reported:", error, context ?? ""),
    captureMessage: (message, context) =>
      console.warn("Message reported:", message, context ?? ""),
    flush: async () => {},
  };
}

export type TestAdapter = ErrorAdapter & {
  /** Everything reported so far, in order. */
  reports: Array<
    ({ error: unknown } | { message: string }) & { context?: ErrorContext }
  >;
};

/** Keeps reports for a test to look at. */
export function testAdapter(): TestAdapter {
  const reports: TestAdapter["reports"] = [];
  return {
    reports,
    captureError: (error, context) => {
      reports.push({ error, context });
    },
    captureMessage: (message, context) => {
      reports.push({ message, context });
    },
    flush: async () => {},
  };
}

/**
 * Where an app reports errors. Make one per app, in a module that shared code can import, and have each process say
 * which tracker it uses:
 *
 * ```ts
 * export const errors = createErrorReporter();
 * // in a Lambda's entry point, after Sentry.init
 * errors.use(sentryAdapter(Sentry));
 * ```
 *
 * That matters when processes use different SDKs for one tracker, as a web app and its queue consumer often do.
 */
export function createErrorReporter(
  options: { adapter?: ErrorAdapter } = {},
): ErrorReporter {
  let adapter = options.adapter ?? consoleAdapter();

  function safely(send: () => void, subject: unknown) {
    try {
      send();
    } catch (reportingError) {
      console.error("Error reporting failed:", reportingError, subject);
    }
  }

  const reporter: ErrorReporter = {
    use(next) {
      adapter = next;
    },
    report(error, context) {
      safely(() => adapter.captureError(error, context), error);
    },
    message(message, context) {
      safely(() => adapter.captureMessage(message, context), message);
    },
    async flush(timeoutMs = 2000) {
      try {
        await adapter.flush(timeoutMs);
      } catch (flushError) {
        console.error("Flushing error reports failed:", flushError);
      }
    },
    wrap<THandler extends LambdaLikeHandler>(handler: THandler): THandler {
      // Decided on the first call, so it doesn't matter whether use() runs before or after wrap().
      let wrapped: LambdaLikeHandler | undefined;
      const invoke = (...args: never[]) => {
        wrapped ??=
          adapter.wrapHandler?.(handler) ??
          (async (...inner: never[]) => {
            try {
              return await handler(...inner);
            } catch (error) {
              reporter.report(error);
              await reporter.flush();
              throw error;
            }
          });
        return wrapped(...args);
      };
      return invoke as THandler;
    },
  };
  return reporter;
}
