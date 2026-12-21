import { describe, expect, it, vi } from "vitest";
import { createErrorReporter, testAdapter } from "../src/index.js";
import type { LambdaLikeHandler } from "@ballast-js/core/errors";

describe("createErrorReporter", () => {
  it("passes errors and messages to the adapter, with their context", () => {
    const adapter = testAdapter();
    const errors = createErrorReporter({ adapter });
    const error = new Error("boom");

    errors.report(error, { tags: { job: "a" } });
    errors.message("odd", { level: "warning" });

    expect(adapter.reports).toEqual([
      { error, context: { tags: { job: "a" } } },
      { message: "odd", context: { level: "warning" } },
    ]);
  });

  it("sends later reports to the adapter given to use()", () => {
    const first = testAdapter();
    const second = testAdapter();
    const errors = createErrorReporter({ adapter: first });

    errors.use(second);
    errors.report("x");

    expect(first.reports).toHaveLength(0);
    expect(second.reports).toHaveLength(1);
  });

  it("never throws when the tracker does", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = () => {
      throw new Error("tracker down");
    };
    const errors = createErrorReporter({
      adapter: {
        captureError: broken,
        captureMessage: broken,
        flush: async () => broken(),
      },
    });

    expect(() => errors.report("x")).not.toThrow();
    expect(() => errors.message("x")).not.toThrow();
    await expect(errors.flush()).resolves.toBeUndefined();
  });
});

describe("wrap", () => {
  it("returns what the handler returns", async () => {
    const errors = createErrorReporter({ adapter: testAdapter() });
    const handler = errors.wrap(async (n: number) => n + 1);

    await expect(handler(1)).resolves.toBe(2);
  });

  it("reports, flushes and rethrows what the handler throws", async () => {
    const adapter = testAdapter();
    const flush = vi.spyOn(adapter, "flush");
    const errors = createErrorReporter({ adapter });
    const error = new Error("boom");

    const handler = errors.wrap(async () => {
      throw error;
    });

    await expect(handler()).rejects.toBe(error);
    expect(adapter.reports).toEqual([{ error, context: undefined }]);
    expect(flush).toHaveBeenCalled();
  });

  it("uses the adapter's own wrapper, even one chosen after wrapping", async () => {
    const errors = createErrorReporter({ adapter: testAdapter() });
    const handler = errors.wrap(async () => "plain");
    let wraps = 0;
    let calls = 0;

    errors.use({
      ...testAdapter(),
      wrapHandler: <THandler extends LambdaLikeHandler>(inner: THandler) => {
        wraps++;
        const counting = (...args: never[]) => {
          calls++;
          return inner(...args);
        };
        return counting as THandler;
      },
    });

    await expect(handler()).resolves.toBe("plain");
    await handler();
    expect({ wraps, calls }).toEqual({ wraps: 1, calls: 2 });
  });
});
