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

  // As `@sentry/aws-serverless` has: its wrapper reads the Lambda context
  const lambdaSdk = () => ({ ...sdk(), wrapHandler: vi.fn((handler: () => Promise<unknown>) => handler) });

  it.each([
    ["use the SDK's own wrapper in Lambda", "worker", 1],
    ["leave the SDK's wrapper alone outside Lambda, as in a container", "", 0],
  ])("%s", async (_name, functionName, calls) => {
    vi.stubEnv("AWS_LAMBDA_FUNCTION_NAME", functionName);
    const s = lambdaSdk();
    const errors = createErrorReporter();
    const failure = new Error("boom");
    const wrapped = applyTransformList(async () => {
      throw failure;
    }, sentryLambdaPlugin({ sdk: s, init: { dsn: "dsn" }, errors }).handler);

    await expect((wrapped as () => Promise<void>)()).rejects.toThrow("boom");
    expect(s.wrapHandler).toHaveBeenCalledTimes(calls);
    // Without the SDK's wrapper, Ballast's own reports and flushes
    expect(s.captureException).toHaveBeenCalledTimes(1 - calls);
    vi.unstubAllEnvs();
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
