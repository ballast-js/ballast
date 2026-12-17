import { Transform, type PassThrough } from "node:stream";

import { createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  ServerRouter: () => createElement("p", null, "hello from the router"),
}));

const { appServer } = await import("../src/server.js");

function fakes() {
  const sdk = { init: vi.fn(), captureException: vi.fn(), captureMessage: vi.fn(), flush: vi.fn(async () => true) };
  const errors = { use: vi.fn(), report: vi.fn(), flush: vi.fn(async () => {}) };
  return { sdk, errors };
}

const request = (init: RequestInit = {}) => new Request("https://example.com/page", init);
const context = {} as never;
const loadContext = {} as never;

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("appServer", () => {
  it("starts Sentry and reports to it when given options", () => {
    const { sdk, errors } = fakes();
    appServer({ errors: errors as never, sentry: { sdk, init: { dsn: "dsn" } } });
    expect(sdk.init).toHaveBeenCalledWith({ dsn: "dsn" });
    expect(errors.use).toHaveBeenCalledOnce();
  });

  it("leaves Sentry alone where nothing should be sent", () => {
    const { sdk, errors } = fakes();
    appServer({ errors: errors as never, sentry: { sdk } });
    expect(sdk.init).not.toHaveBeenCalled();
    expect(errors.use).not.toHaveBeenCalled();
  });

  it("reports what React Router caught as unhandled, except what isn't a bug", () => {
    const { sdk, errors } = fakes();
    const { handleError } = appServer({ errors: errors as never, sentry: { sdk } });
    const error = new Error("boom");
    handleError(error, { request: request() });
    expect(sdk.captureException).toHaveBeenCalledWith(error, { mechanism: { type: "react-router", handled: false } });

    sdk.captureException.mockClear();
    handleError({ status: 404, statusText: "", internal: true, data: "" }, { request: request() });
    handleError(error, { request: request({ signal: AbortSignal.abort() }) });
    expect(sdk.captureException).not.toHaveBeenCalled();
  });

  it("falls back to the app's own reporter without Sentry", () => {
    const { errors } = fakes();
    const { handleError } = appServer({ errors: errors as never });
    const error = new Error("boom");
    handleError(error, { request: request() });
    expect(errors.report).toHaveBeenCalledWith(error);
  });

  it("holds each response until reports are sent", async () => {
    const { errors } = fakes();
    const { instrumentations } = appServer({ errors: errors as never });
    let wrapped: ((handle: () => Promise<void>) => Promise<void>) | undefined;
    instrumentations[0]!.handler!({ instrument: (hooks: any) => (wrapped = hooks.request) } as never);
    await wrapped!(async () => {});
    expect(errors.flush).toHaveBeenCalled();
  });

  it("exports the stream timeout, 5 seconds unless told otherwise", () => {
    const { errors } = fakes();
    expect(appServer({ errors: errors as never }).streamTimeout).toBe(5_000);
    expect(appServer({ errors: errors as never, streamTimeout: 1000 }).streamTimeout).toBe(1000);
  });
});

describe("handleRequest", () => {
  const { errors } = fakes();
  const server = appServer({ errors: errors as never });
  // React Router accepts whatever a handler resolves to, so this is typed that way. It's a Response.
  const handleRequest = async (...args: Parameters<typeof server.handleRequest>) =>
    (await server.handleRequest(...args)) as Response;

  it("answers HEAD with the headers alone", async () => {
    const response = await handleRequest(request({ method: "HEAD" }), 200, new Headers({ "X-Test": "1" }), context, loadContext);
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Test")).toBe("1");
    expect(await response.text()).toBe("");
  });

  it("streams the page as HTML", async () => {
    const response = await handleRequest(request(), 200, new Headers(), context, loadContext);
    expect(response.headers.get("Content-Type")).toBe("text/html");
    expect(await response.text()).toContain("hello from the router");
  });

  it("waits for the whole page for bots", async () => {
    const response = await handleRequest(request({ headers: { "user-agent": "Googlebot/2.1" } }), 200, new Headers(), context, loadContext);
    expect(await response.text()).toContain("hello from the router");
  });
});

describe("tracing", () => {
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
              callback(null, String(chunk).replace("</head>", '<meta name="sentry-trace"></head>'));
            },
          });
          transform.pipe(body);
          return transform;
        }),
        wrapSentryHandleRequest: vi.fn((handle: (...args: any[]) => Promise<Response>) => {
          wrapped();
          return handle;
        }),
      },
    };
  }

  it("adds Sentry's instrumentation after the wait for reports and each request's own trace, without reporting errors twice", () => {
    const { sdk, errors, serverInstrumentation } = tracingSdk();
    const { instrumentations } = appServer({ errors: errors as never, sentry: { sdk, tracing: true } });
    expect(instrumentations).toHaveLength(3);
    expect(instrumentations[0]).toBe(serverInstrumentation);
    expect(sdk.createSentryServerInstrumentation).toHaveBeenCalledWith({ captureErrors: false });
  });

  it("wraps the request handler and pipes the page through the trace tags", async () => {
    const { sdk, errors, wrapped } = tracingSdk();
    const { handleRequest } = appServer({ errors: errors as never, sentry: { sdk, tracing: true } });
    expect(wrapped).toHaveBeenCalledOnce();
    const response = (await handleRequest(request(), 200, new Headers(), context, loadContext)) as Response;
    expect(await response.text()).toContain("hello from the router");
    expect(sdk.getMetaTagTransformer).toHaveBeenCalledOnce();
  });

  it("does nothing unless asked", () => {
    const { sdk, errors } = tracingSdk();
    const { instrumentations } = appServer({ errors: errors as never, sentry: { sdk } });
    expect(instrumentations).toHaveLength(1);
    expect(sdk.wrapSentryHandleRequest).not.toHaveBeenCalled();
  });

  it("says so when the SDK can't trace", () => {
    const { sdk, errors } = fakes();
    expect(() => appServer({ errors: errors as never, sentry: { sdk, tracing: true } })).toThrow(/createSentryServerInstrumentation/);
  });
});
