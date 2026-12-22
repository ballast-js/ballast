/** What can be said about a report. Every adapter should carry these through as best it can. */
export type ErrorContext = {
  /** Short values to search and group by. */
  tags?: Record<string, string>;
  /** Anything else worth reading alongside the report. */
  extra?: Record<string, unknown>;
  level?: "fatal" | "error" | "warning" | "info";
};

export type LambdaLikeHandler = (...args: never[]) => unknown;

/**
 * An error tracker. `consoleAdapter()` and `testAdapter()` are here; `sentryAdapter()` is in
 * `@ballast-js/errors/sentry`. Implement this to add another.
 */
export type ErrorAdapter = {
  captureError: (error: unknown, context?: ErrorContext) => void;
  captureMessage: (message: string, context?: ErrorContext) => void;
  /** Waits for queued reports to be sent, for at most `timeoutMs`. */
  flush: (timeoutMs: number) => Promise<void>;
  /**
   * For a tracker with its own way of wrapping a Lambda handler (which may also report timeouts). Without it, the
   * reporter reports, flushes and rethrows.
   */
  wrapHandler?: <THandler extends LambdaLikeHandler>(
    handler: THandler,
  ) => THandler;
};

export type ErrorReporter = {
  /** Sends this process's reports somewhere else. Call it at startup, after setting up the tracker's SDK. */
  use: (adapter: ErrorAdapter) => void;
  /** Never throws: a broken tracker must not hide the error it was given. */
  report: (error: unknown, context?: ErrorContext) => void;
  /** Reports something that's worth knowing about but wasn't thrown. Never throws. */
  message: (message: string, context?: ErrorContext) => void;
  /** Waits for queued reports to be sent. Call it before a Lambda returns, or it may freeze first. Never throws. */
  flush: (timeoutMs?: number) => Promise<void>;
  /** Wraps a Lambda handler so that whatever it throws is reported before the Lambda freezes. */
  wrap: <THandler extends LambdaLikeHandler>(handler: THandler) => THandler;
};

export type ReactRouterErrorsOptions = {
  /**
   * How to report an error React Router caught. The default is `errors.report(error)`. Pass your own to say more, such
   * as that Sentry should count it as unhandled. It must only queue the report; the wait is taken care of.
   */
  report?: (error: unknown, args: { request: Request }) => void;
  /** The longest a response is held while reports are sent. */
  flushTimeoutMs?: number;
};
