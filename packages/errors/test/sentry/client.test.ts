import type { ClientOnErrorFunction } from "react-router";
import { describe, expect, it, vi } from "vitest";
import {
  sentryClientInstrumentationsTransform,
  sentryClientOnErrorTransform,
} from "../../src/sentry/client";

const sdk = () => ({ init: vi.fn(), sentryOnError: vi.fn() });

const errorInfo: Parameters<ClientOnErrorFunction>[1] = {
  location: {
    pathname: "/",
    search: "",
    hash: "",
    state: null,
    key: "default",
    mask: undefined,
  },
  params: {},
  pattern: "/",
};

describe("sentryClientOnErrorTransform", () => {
  it("starts Sentry from the VITE_ settings", () => {
    const s = sdk();
    sentryClientOnErrorTransform({
      sdk: s,
      env: {
        VITE_SENTRY_DSN: "dsn",
        VITE_SENTRY_ENVIRONMENT: "staging",
        VITE_SENTRY_RELEASE: "abc",
        OTHER: 1,
      },
      init: { integrations: [] },
    })(undefined);
    expect(s.init).toHaveBeenCalledWith({
      dsn: "dsn",
      environment: "staging",
      release: "abc",
      integrations: [],
    });
  });

  it("skips routine errors", () => {
    const s = sdk();
    const onError = sentryClientOnErrorTransform({ sdk: s, env: {} })(
      undefined,
    );

    onError!(new Error("boom"), errorInfo);
    onError!(
      { status: 404, statusText: "", internal: true, data: "" },
      errorInfo,
    );
    expect(s.sentryOnError).toHaveBeenCalledTimes(1);
  });

  it("traces page loads and navigations when asked, keeping the app's own integrations", () => {
    const tracingIntegration = { name: "tracing" };
    const instrumentation = {};
    const s = {
      ...sdk(),
      reactRouterTracingIntegration: vi.fn(() => tracingIntegration),
      createSentryClientInstrumentation: vi.fn(() => instrumentation),
    };
    const replay = { name: "replay" };

    sentryClientOnErrorTransform({
      sdk: s,
      env: {},
      tracing: { tracePropagationTargets: [/^\//] },
      init: { integrations: [replay] },
    })(undefined);

    expect(s.init).toHaveBeenCalledWith(
      expect.objectContaining({
        tracesSampleRate: 1.0,
        tracePropagationTargets: [/^\//],
        integrations: [tracingIntegration, replay],
      }),
    );
  });

  it("doesn't trace unless asked", () => {
    const s = {
      ...sdk(),
      reactRouterTracingIntegration: vi.fn(),
      createSentryClientInstrumentation: vi.fn(),
    };
    sentryClientOnErrorTransform({ sdk: s, env: {} })(undefined);
    expect(s.reactRouterTracingIntegration).not.toHaveBeenCalled();
    expect(s.init).toHaveBeenCalledWith(
      expect.not.objectContaining({ tracesSampleRate: expect.anything() }),
    );
  });

  it("says so when the SDK can't trace", () => {
    expect(() =>
      sentryClientOnErrorTransform({ sdk: sdk(), env: {}, tracing: true })(
        undefined,
      ),
    ).toThrow(/reactRouterTracingIntegration/);
  });
});

describe("sentryClientInstrumentationTransform", () => {
  it("traces page loads and navigations when asked, keeping the app's own integrations", () => {
    const tracingIntegration = { name: "tracing" };
    const instrumentation = {};
    const s = {
      ...sdk(),
      reactRouterTracingIntegration: vi.fn(() => tracingIntegration),
      createSentryClientInstrumentation: vi.fn(() => instrumentation),
    };
    const replay = { name: "replay" };

    sentryClientInstrumentationsTransform({
      sdk: s,
      env: {},
      tracing: { tracePropagationTargets: [/^\//] },
      init: { integrations: [replay] },
    })([]);

    expect(s.createSentryClientInstrumentation).toHaveBeenCalledWith({
      captureErrors: false,
    });
  });

  it("says so when the SDK can't trace", () => {
    expect(() =>
      sentryClientInstrumentationsTransform({
        sdk: sdk(),
        env: {},
        tracing: true,
      })([]),
    ).toThrow(/createSentryClientInstrumentation/);
  });
});
