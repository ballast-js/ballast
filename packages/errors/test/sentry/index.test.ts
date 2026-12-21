import * as serverless from "@sentry/aws-serverless";
import * as reactRouter from "@sentry/react-router";
import { describe, expect, it, vi } from "vitest";
import { createErrorReporter } from "../../src/index.js";
import { sentryAdapter, type SentrySdk } from "../../src/sentry/index.js";

function fakeSdk() {
  return {
    captureException: vi.fn(),
    captureMessage: vi.fn(),
    flush: vi.fn(async () => true),
  } satisfies SentrySdk;
}

describe("sentryAdapter", () => {
  it("passes reports and their context to the SDK", async () => {
    const sdk = fakeSdk();
    const errors = createErrorReporter({ adapter: sentryAdapter(sdk) });

    errors.report("e", { tags: { a: "1" } });
    errors.message("m", { level: "warning" });
    await errors.flush(50);

    expect(sdk.captureException).toHaveBeenCalledWith("e", {
      tags: { a: "1" },
    });
    expect(sdk.captureMessage).toHaveBeenCalledWith("m", { level: "warning" });
    expect(sdk.flush).toHaveBeenCalledWith(50);
  });

  it("wraps with the SDK's Lambda wrapper when it has one", async () => {
    const wrapHandler = vi.fn(
      (handler: () => Promise<string>, _options?: object) => handler,
    );
    const errors = createErrorReporter({
      adapter: sentryAdapter({ ...fakeSdk(), wrapHandler }),
    });

    await errors.wrap(async () => "ok")();

    expect(wrapHandler).toHaveBeenCalledWith(expect.any(Function), {
      captureTimeoutWarning: true,
    });
  });

  // Checked by `typecheck`: the real SDKs have the shape the adapter asks for.
  it("accepts the Lambda and React Router SDKs", () => {
    expect(sentryAdapter(serverless).wrapHandler).toBeDefined();
    expect(sentryAdapter(reactRouter).captureError).toBeDefined();
  });
});
