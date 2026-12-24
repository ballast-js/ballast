import { afterEach, describe, expect, it, vi } from "vitest";
import { createJobQueue, type JobQueueOptions } from "../src/index.js";
import { memoryBackend, type MemoryBackendOptions } from "./memoryBackend.js";

function setup(options?: MemoryBackendOptions) {
  const backend = memoryBackend(options);
  const onError = vi.fn<NonNullable<JobQueueOptions<object>["onError"]>>();
  const context = vi.fn<() => object>(() => ({}));
  const queue = createJobQueue({ producer: () => backend.producer, context, onError });
  return { backend, queue, onError, context };
}

afterEach(() => vi.useRealTimers());

describe("a backend whose consumer fetches its messages", () => {
  it("runs what was sent before and after the worker started, building the context once per batch", async () => {
    const { backend, queue, context } = setup();
    const seen: number[] = [];
    const job = queue.defineJob<number>({ name: "a", handler: async (n) => void seen.push(n) });
    await job.perform(1);
    await job.perform(2);

    const worker = backend.createConsumer(queue);
    expect(seen).toEqual([]);
    await worker.start();
    await vi.waitFor(() => expect(seen).toEqual([1, 2]));
    expect(context).toHaveBeenCalledTimes(1);

    await job.perform(3);
    await vi.waitFor(() => expect(seen).toEqual([1, 2, 3]));
    await worker.stop();
  });

  it("retries only the message that failed, then sets it aside", async () => {
    const { backend, queue, onError } = setup({ maxAttempts: 3 });
    const runs: boolean[] = [];
    const job = queue.defineJob<boolean>({
      name: "a",
      async handler(fail) {
        runs.push(fail);
        if (fail) throw new Error("no");
      },
    });
    await job.perform(false);
    await job.perform(true);

    const worker = backend.createConsumer(queue);
    await worker.start();
    await vi.waitFor(() => expect(backend.deadLetters).toHaveLength(1));
    await worker.stop();

    expect(runs).toEqual([false, true, true, true]);
    expect(backend.deadLetters).toEqual([JSON.stringify({ jobName: "a", payload: true })]);
    expect(backend.waitingCount()).toBe(0);
    expect(onError).toHaveBeenCalledTimes(3);
  });

  it("sets aside a message it can't read", async () => {
    const { backend, queue, onError } = setup({ maxAttempts: 1 });
    const worker = backend.createConsumer(queue);
    await worker.start();
    backend.push("not json");
    await vi.waitFor(() => expect(backend.deadLetters).toEqual(["not json"]));
    await worker.stop();
    expect(onError).toHaveBeenCalledWith(expect.any(SyntaxError), { jobName: undefined, source: "consumer" });
  });

  it("holds a delayed job back", async () => {
    vi.useFakeTimers();
    const { backend, queue } = setup();
    const handler = vi.fn<() => Promise<void>>(async () => {});
    const job = queue.defineJob({ name: "a", delaySeconds: 60, handler });
    const worker = backend.createConsumer(queue);
    await worker.start();
    await job.perform(null);

    await vi.advanceTimersByTimeAsync(59_000);
    expect(handler).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(handler).toHaveBeenCalledOnce();
    await worker.stop();
  });

  it("waits for the running job when stopped, and leaves the rest queued", async () => {
    const { backend, queue } = setup({ batchSize: 1 });
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => (finish = resolve));
    const started: number[] = [];
    const job = queue.defineJob<number>({
      name: "a",
      async handler(n) {
        started.push(n);
        await gate;
      },
    });
    await job.perform(1);
    await job.perform(2);

    const worker = backend.createConsumer(queue);
    await worker.start();
    await vi.waitFor(() => expect(started).toEqual([1]));

    let stopped = false;
    const stopping = worker.stop().then(() => (stopped = true));
    await new Promise((resolve) => setImmediate(resolve));
    expect(stopped).toBe(false);

    finish();
    await stopping;
    expect(started).toEqual([1]);
    expect(backend.waitingCount()).toBe(1);
  });

  it("refuses to make a consumer for two jobs of the same name", () => {
    const { backend, queue } = setup();
    queue.defineJob({ name: "a", handler: async () => {} });
    queue.defineJob({ name: "a", handler: async () => {} });
    expect(() => backend.createConsumer(queue)).toThrow(/"a"/);
  });
});
