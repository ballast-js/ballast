/** Ported from Songwriters in Seattle, where this code began */
import { describe, expect, it, vi } from "vitest";
import { processTracked, type WorkTracker } from "../src/tracking.js";

const NOW = new Date("2026-06-13T12:00:00Z");

describe("processTracked", () => {
  const tracker = (
    overrides: Partial<WorkTracker<string>> = {},
  ): WorkTracker<string> => ({
    exclusive: true,
    claim: async () => ["claimed"],
    ...overrides,
  });

  it("finishes what's unfinished before claiming, and returns what act returned", async () => {
    const order: string[] = [];

    const results = await processTracked({
      tracker: tracker({
        unfinished: async () => ["unfinished"],
      }),
      act: async (unit) => {
        order.push(unit);
        return unit.toUpperCase();
      },
      now: NOW,
    });

    expect(order).toEqual(["unfinished", "claimed"]);
    expect(results).toEqual(["UNFINISHED", "CLAIMED"]);
  });

  it("completes a unit after its act, releases one whose act threw, and neither for the other", async () => {
    const complete = vi
      .fn<(unit: string) => Promise<void>>()
      .mockResolvedValue(undefined);
    const release = vi
      .fn<(unit: string) => Promise<void>>()
      .mockResolvedValue(undefined);

    await processTracked({
      tracker: tracker({
        claim: async () => ["ok", "bad"],
        complete,
        release,
      }),
      act: async (unit) => {
        if (unit === "bad") throw new Error("boom");
      },
      now: NOW,
    }).catch(() => {});

    expect(complete.mock.calls.map(([unit]) => unit)).toEqual(["ok"]);
    expect(release.mock.calls.map(([unit]) => unit)).toEqual(["bad"]);
  });

  it("reports a failure to release alongside the failure it was releasing", async () => {
    const error = await processTracked({
      tracker: tracker({
        release: async () => {
          throw new Error("release broke");
        },
      }),
      act: async () => {
        throw new Error("act broke");
      },
      now: NOW,
      failureMessage: (count) => `${count} failed`,
    }).catch((e) => e);

    expect(error).toBeInstanceOf(AggregateError);
    expect(error.message).toBe("2 failed");
    expect(error.errors.map((e: Error) => e.message)).toEqual([
      "act broke",
      "release broke",
    ]);
  });

  it("acts on up to `concurrency` units at once, keeps result order, and tries all when one fails", async () => {
    let running = 0;
    let peak = 0;
    const attempted: string[] = [];

    const results = await processTracked({
      tracker: tracker({ claim: async () => ["a", "b", "c", "d", "e"] }),
      act: async (unit) => {
        running += 1;
        peak = Math.max(peak, running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        attempted.push(unit);
        running -= 1;
        if (unit === "c") throw new Error("c failed");
        return unit;
      },
      now: NOW,
      concurrency: 2,
    }).catch((error) => error);

    expect(peak).toBe(2);
    expect([...attempted].sort()).toEqual(["a", "b", "c", "d", "e"]);
    expect(results).toBeInstanceOf(AggregateError);

    // Without a failure, results come back in the units' order.
    const ok = await processTracked({
      tracker: tracker({ claim: async () => ["a", "b", "c"] }),
      act: async (unit) => unit,
      now: NOW,
      concurrency: 3,
    });
    expect(ok).toEqual(["a", "b", "c"]);
  });

  it("treats a unit whose completion failed as failed, and releases it", async () => {
    const release = vi
      .fn<(unit: string) => Promise<void>>()
      .mockResolvedValue(undefined);

    const error = await processTracked({
      tracker: tracker({
        complete: async () => {
          throw new Error("couldn't record it");
        },
        release,
      }),
      act: async () => {},
      now: NOW,
    }).catch((e) => e);

    expect(error).toBeInstanceOf(AggregateError);
    expect(release).toHaveBeenCalledWith("claimed", NOW);
  });
});
