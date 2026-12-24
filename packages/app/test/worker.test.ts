import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { nextRun, runWorker } from "../src/worker.js";

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-01-01T00:02:00Z") });
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("nextRun", () => {
  it("counts an interval from the epoch", () => {
    expect(nextRun({ every: "5 minutes" }, new Date()).toISOString()).toBe("2026-01-01T00:05:00.000Z");
    expect(nextRun({ every: "1 day" }, new Date()).toISOString()).toBe("2026-01-02T00:00:00.000Z");
  });

  it("reads a cron expression in UTC", () => {
    expect(nextRun({ cron: "0 14 * * 1" }, new Date()).toISOString()).toBe("2026-01-05T14:00:00.000Z");
  });
});

describe("runWorker", () => {
  const minutes = (n: number) => vi.advanceTimersByTimeAsync(n * 60_000);
  const signals: NodeJS.Signals[] = [];

  it("runs a sweep at each of its times, under its lock", async () => {
    const run = vi.fn(async () => {});
    const lock = vi.fn(async (_key: string, task: () => Promise<void>) => (await task(), true));
    const worker = await runWorker({ sweeps: [{ name: "tidy", schedule: { every: "5 minutes" }, run }], lock, signals });

    await minutes(2);
    expect(run).not.toHaveBeenCalled();
    await minutes(6);
    expect(run).toHaveBeenCalledTimes(2);
    expect(lock).toHaveBeenCalledWith("ballast:sweep:tidy", expect.any(Function));

    await worker.stop();
    await minutes(10);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("keeps a sweep's schedule after it fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const run = vi.fn(async () => {
      throw new Error("no");
    });
    const worker = await runWorker({ sweeps: [{ name: "tidy", schedule: { every: "1 minute" }, run }], signals });
    await minutes(2);
    expect(run).toHaveBeenCalledTimes(2);
    await worker.stop();
  });

  it("starts and stops its consumers, waiting for a running sweep", async () => {
    let finish!: () => void;
    const consumer = { start: vi.fn(async () => {}), stop: vi.fn(async () => {}) };
    const run = () => new Promise<void>((resolve) => (finish = resolve));
    const worker = await runWorker({
      consumers: [consumer],
      sweeps: [{ name: "tidy", schedule: { every: "1 minute" }, run }],
      signals,
    });
    expect(consumer.start).toHaveBeenCalled();
    await minutes(1);

    let stopped = false;
    const stopping = worker.stop().then(() => (stopped = true));
    await minutes(0);
    expect(stopped).toBe(false);
    finish();
    await stopping;
    expect(consumer.stop).toHaveBeenCalled();
  });
});
