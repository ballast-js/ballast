import { applyTransformList } from "@ballast-js/core/transforms";
import { describe, expect, it, vi } from "vitest";

import { createErrorReporter } from "../../src/index";
import sentryLambdaPlugin from "../../src/sentry/lambda";

const sdk = () => ({
  init: vi.fn(),
  captureException: vi.fn(),
  captureMessage: vi.fn(),
  flush: vi.fn(async () => true),
});

describe("the Sentry lambda transforms", () => {
  it("start Sentry, report to it, and report what the handler throws", async () => {
    const s = sdk();
    const errors = createErrorReporter();
    const failure = new Error("boom");
    const { handler } = sentryLambdaPlugin({ sdk: s, init: { dsn: "dsn" }, errors });
    const wrapped = applyTransformList(async () => {
      throw failure;
    }, handler);

    expect(s.init).toHaveBeenCalledWith({ dsn: "dsn", enableRuntimeChannelInjection: false });
    await expect((wrapped as () => Promise<void>)()).rejects.toThrow("boom");
    expect(s.captureException).toHaveBeenCalledWith(failure, undefined);
    expect(s.flush).toHaveBeenCalled();
  });

  it("let the app keep runtime channel injection on", () => {
    const s = sdk();
    const init = { dsn: "dsn", enableRuntimeChannelInjection: true };
    applyTransformList(async () => {}, sentryLambdaPlugin({ sdk: s, init, errors: createErrorReporter() }).handler);
    expect(s.init).toHaveBeenCalledWith(init);
  });

  it("leave the handler alone where nothing should be sent", () => {
    const s = sdk();
    const original = async () => {};
    const { handler } = sentryLambdaPlugin({ sdk: s, errors: createErrorReporter() });
    expect(applyTransformList(original, handler)).toBe(original);
    expect(s.init).not.toHaveBeenCalled();
  });
});
