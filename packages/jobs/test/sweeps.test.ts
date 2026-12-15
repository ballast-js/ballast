import { afterEach, describe, expect, it, vi } from "vitest";
import { createDefineSweep, sweepResourceName } from "../src/sweeps.js";

afterEach(() => vi.restoreAllMocks());

describe("defineSweep", () => {
  it("passes the current time, logs the summary and returns it", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const run = vi.fn<(now: Date) => Promise<{ count: number }>>(async () => ({ count: 2 }));
    const handler = createDefineSweep<"a">()("a", run);
    await expect(handler()).resolves.toEqual({ count: 2 });
    expect(run.mock.calls[0]?.[0]).toBeInstanceOf(Date);
    expect(log).toHaveBeenCalledWith(JSON.stringify({ sweep: "a", count: 2 }));
  });

  it("waits for the error hook before failing", async () => {
    const order: string[] = [];
    const defineSweep = createDefineSweep<"a">({
      onError: async (_error, { sweepName }) => {
        await new Promise((resolve) => setImmediate(resolve));
        order.push(`reported ${sweepName}`);
      },
    });
    const handler = defineSweep("a", async () => {
      throw new Error("boom");
    });
    await handler().catch(() => order.push("rejected"));
    expect(order).toEqual(["reported a", "rejected"]);
  });

  it("fails with the sweep's own error when the hook throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const handler = createDefineSweep<"a">({
      onError: () => {
        throw new Error("tracker down");
      },
    })("a", async () => {
      throw new Error("boom");
    });
    await expect(handler()).rejects.toThrow("boom");
  });
});

describe("sweepResourceName", () => {
  // Deployed crons are identified by this name.
  it("matches the names apps already use", () => {
    expect(sweepResourceName("expire-checkout-holds")).toBe("ExpireCheckoutHolds");
    expect(sweepResourceName("purge-unattached-blobs")).toBe("PurgeUnattachedBlobs");
  });
});
