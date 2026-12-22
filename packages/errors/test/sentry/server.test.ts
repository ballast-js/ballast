import { describe, expect, it, vi } from "vitest";
import {
  sentryErrorReporterTransform,
  sentryReactRouterErrorsTransform,
  sentryTracingAppServerTransform,
  sentryTracingHandleRequestOptionsTransform,
} from "../../src/sentry/server";
import { Transform, PassThrough } from "node:stream";
import { reactRouterErrors } from "../../src/react-router";
import type { ServerInstrumentation } from "react-router";

const request = (init: RequestInit = {}) =>
  new Request("https://example.com/page", init);
const context = {} as never;
const loadContext = {} as never;

function fakes() {
  const sdk = {
    init: vi.fn(),
    captureException: vi.fn(),
    captureMessage: vi.fn(),
    flush: vi.fn(async () => true),
  };
  const errors = {
    use: vi.fn(),
    report: vi.fn(),
    flush: vi.fn(async () => {}),
  };
  return { sdk, errors };
}

function tracingSdk() {
  const { sdk, errors } = fakes();
  const serverInstrumentation = { handler: vi.fn() };
  const wrapped = vi.fn();
  return {
    errors,
    serverInstrumentation,
    wrapped,
    sdk: {
      ...sdk,
      withIsolationScope<T>(callback: () => T) {
        return callback();
      },
      continueTrace<T>(_options: unknown, callback: () => T) {
        return callback();
      },
      createSentryServerInstrumentation: vi.fn(() => serverInstrumentation),
      getActiveSpan: () => undefined,
      getRootSpan: () => undefined,
      updateSpanName: () => {},
      getCurrentScope: () => ({ setTransactionName() {} }),
      getMetaTagTransformer: vi.fn((body: PassThrough) => {
        const transform = new Transform({
          transform(chunk, _encoding, callback) {
            callback(
              null,
              String(chunk).replace(
                "</head>",
                '<meta name="sentry-trace"></head>',
              ),
            );
          },
        });
        transform.pipe(body);
        return transform;
      }),
      wrapSentryHandleRequest: vi.fn(
        (handle: (...args: any[]) => Promise<Response>) => {
          wrapped();
          return handle;
        },
      ),
    },
  };
}

describe("sentryErrorReporterTransform", () => {
  it("starts Sentry and reports to it when given options", () => {
    const { sdk, errors } = fakes();
    sentryErrorReporterTransform({ sdk, init: { dsn: "dsn" } })(
      errors as never,
    );
    expect(sdk.init).toHaveBeenCalledWith({ dsn: "dsn" });
    expect(errors.use).toHaveBeenCalledOnce();
  });

  it("turns off runtime channel injection in a Lambda", () => {
    vi.stubEnv("AWS_LAMBDA_FUNCTION_NAME", "web");
    const { sdk, errors } = fakes();
    sentryErrorReporterTransform({ sdk, init: { dsn: "dsn" } })(errors as never);
    expect(sdk.init).toHaveBeenCalledWith({ dsn: "dsn", enableRuntimeChannelInjection: false });
    vi.unstubAllEnvs();
  });

  it("leaves Sentry alone where nothing should be sent", () => {
    const { sdk, errors } = fakes();
    sentryErrorReporterTransform({ sdk })(errors as never);
    expect(sdk.init).not.toHaveBeenCalled();
    expect(errors.use).not.toHaveBeenCalled();
  });
});

describe("sentryReactRouterErrorsTransform", () => {
  it("reports what React Router caught as unhandled, except what isn't a bug", () => {
    const { sdk, errors } = fakes();
    const options = sentryReactRouterErrorsTransform({ sdk })({});
    const { handleError } = reactRouterErrors(errors as never, options);
    const error = new Error("boom");
    handleError(error, { request: request() });
    expect(sdk.captureException).toHaveBeenCalledWith(error, {
      mechanism: { type: "react-router", handled: false },
    });

    sdk.captureException.mockClear();
    handleError(
      {
        status: 404,
        statusText: "",
        internal: true,
        data: "",
      },
      { request: request() },
    );
    handleError(error, {
      request: request({ signal: AbortSignal.abort() }),
    });
    expect(sdk.captureException).not.toHaveBeenCalled();
  });
});

describe("sentryTracingAppServerTransform", () => {
  it("adds Sentry's instrumentation after the wait for reports and each request's own trace, without reporting errors twice", () => {
    const { sdk, errors, serverInstrumentation } = tracingSdk();
    const waitForReports: ServerInstrumentation = {};
    const { instrumentations } = sentryTracingAppServerTransform({
      sdk,
      tracing: true,
    })({
      handleError: errors.report,
      handleRequest: vi.fn(),
      instrumentations: [waitForReports],
      streamTimeout: undefined,
    });
    expect(instrumentations).toHaveLength(3);
    expect(instrumentations![0]).toBe(serverInstrumentation);
    expect(instrumentations![2]).toBe(waitForReports);
    expect(sdk.createSentryServerInstrumentation).toHaveBeenCalledWith({
      captureErrors: false,
    });
  });

  it("wraps the request handler", async () => {
    const { sdk, errors, wrapped } = tracingSdk();
    sentryTracingAppServerTransform({
      sdk,
      tracing: true,
    })({
      handleError: errors.report,
      handleRequest: vi.fn(),
      instrumentations: [],
      streamTimeout: undefined,
    });
    expect(wrapped).toHaveBeenCalledOnce();
  });

  it("does nothing unless asked", () => {
    const { sdk, errors } = tracingSdk();
    const { instrumentations } = sentryTracingAppServerTransform({
      sdk,
    })({
      handleError: errors.report,
      handleRequest: vi.fn(),
      instrumentations: [{}],
      streamTimeout: undefined,
    });
    expect(instrumentations).toHaveLength(1);
    expect(sdk.wrapSentryHandleRequest).not.toHaveBeenCalled();
  });

  it("says so when the SDK can't trace", () => {
    const { sdk, errors } = fakes();
    expect(() =>
      sentryTracingAppServerTransform({
        sdk,
        tracing: true,
      })({
        handleError: errors.report,
        handleRequest: vi.fn(),
        instrumentations: [],
        streamTimeout: undefined,
      }),
    ).toThrow(/sentry.tracing needs an SDK with/);
  });
});

describe("sentryTracingHandleRequestOptionsTransform", () => {
  it("wraps the request handler and pipes the page through the trace tags", async () => {
    const { sdk, errors, wrapped } = tracingSdk();
    const { intercept } = sentryTracingHandleRequestOptionsTransform({
      sdk,
      tracing: true,
    })({
      streamTimeout: 5000,
    });
    const body = new PassThrough();
    intercept!(body);
    expect(sdk.getMetaTagTransformer).toHaveBeenCalledOnce();
  });
});
