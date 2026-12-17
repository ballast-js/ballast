import { beforeEach, describe, expect, it, vi } from "vitest";

const hydrateRoot = vi.fn();
vi.mock("react-dom/client", () => ({ hydrateRoot }));
vi.mock("react-router/dom", () => ({ HydratedRouter: () => null }));

const { appClient } = await import("../src/client.js");

const sdk = () => ({ init: vi.fn(), sentryOnError: vi.fn() });

beforeEach(() => {
  hydrateRoot.mockReset();
  vi.stubGlobal("document", { id: "document" });
});

describe("appClient", () => {
  it("starts Sentry from the VITE_ settings before hydrating", () => {
    const s = sdk();
    appClient({
      sentry: {
        sdk: s,
        env: { VITE_SENTRY_DSN: "dsn", VITE_SENTRY_ENVIRONMENT: "staging", VITE_SENTRY_RELEASE: "abc", OTHER: 1 },
        init: { integrations: [] },
      },
    });
    expect(s.init).toHaveBeenCalledWith({ dsn: "dsn", environment: "staging", release: "abc", integrations: [] });
    expect(hydrateRoot).not.toHaveBeenCalled();
  });

  it("hydrates the document, with routine errors skipped", () => {
    const s = sdk();
    const { hydrate, onError } = appClient({ sentry: { sdk: s, env: {} } });
    hydrate();
    expect(hydrateRoot).toHaveBeenCalledOnce();
    expect(hydrateRoot.mock.calls[0]![0]).toEqual({ id: "document" });

    onError!(new Error("boom"));
    onError!({ status: 404, statusText: "", internal: true, data: "" });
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
    appClient({ sentry: { sdk: s, env: {}, tracing: { tracePropagationTargets: [/^\//] }, init: { integrations: [replay] } } }).hydrate();
    expect(s.init).toHaveBeenCalledWith(
      expect.objectContaining({ tracesSampleRate: 1.0, tracePropagationTargets: [/^\//], integrations: [tracingIntegration, replay] }),
    );
    expect(s.createSentryClientInstrumentation).toHaveBeenCalledWith({ captureErrors: false });
  });

  it("doesn't trace unless asked", () => {
    const s = { ...sdk(), reactRouterTracingIntegration: vi.fn(), createSentryClientInstrumentation: vi.fn() };
    appClient({ sentry: { sdk: s, env: {} } });
    expect(s.reactRouterTracingIntegration).not.toHaveBeenCalled();
    expect(s.init).toHaveBeenCalledWith(expect.not.objectContaining({ tracesSampleRate: expect.anything() }));
  });

  it("says so when the SDK can't trace", () => {
    expect(() => appClient({ sentry: { sdk: sdk(), env: {}, tracing: true } })).toThrow(/reactRouterTracingIntegration/);
  });

  it("works without Sentry", () => {
    const { hydrate, onError } = appClient();
    expect(onError).toBeUndefined();
    hydrate();
    expect(hydrateRoot).toHaveBeenCalledOnce();
  });
});
