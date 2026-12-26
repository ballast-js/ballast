import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { provideProducer, providedProducer } from "../src/defaultProducer.js";
import { createJobQueue, type JobProducer } from "../src/index.js";
import { runJobInline, testQueue, withJobProducer } from "../src/testing.js";

const before = providedProducer();
const queue = testQueue();
beforeEach(queue.reset);
afterAll(() => provideProducer(before));

const jobs = createJobQueue({ context: () => ({}) });
const handler = vi.fn(async (_payload: { at: Date | number }) => {});
const greet = jobs.defineJob({ name: "greet", handler });

const client = createClient({ url: ":memory:" });
const db = drizzle({ client });
afterAll(() => client.close());

afterEach(() => {
  vi.restoreAllMocks();
  handler.mockClear();
});

describe("testQueue", () => {
  it("records what's performed, without running it", async () => {
    await greet.perform({ at: 1 });
    await greet.perform({ at: 2 });
    expect(queue.queued).toEqual([
      { jobName: "greet", payload: { at: 1 } },
      { jobName: "greet", payload: { at: 2 } },
    ]);
    expect(handler).not.toHaveBeenCalled();
  });

  it("records the payload as it would travel", async () => {
    await greet.perform({ at: new Date(0) });
    expect(queue.queued).toEqual([{ jobName: "greet", payload: { at: "1970-01-01T00:00:00.000Z" } }]);
  });

  it("fails the next enqueue only", async () => {
    queue.failNext(new Error("queue down"));
    await expect(greet.perform({ at: 1 })).rejects.toThrow("queue down");
    await greet.perform({ at: 2 });
    expect(queue.queued).toEqual([{ jobName: "greet", payload: { at: 2 } }]);
  });

  it("forgets what was queued, and a pending failure, on reset", async () => {
    await greet.perform({ at: 1 });
    queue.failNext();
    queue.reset();
    expect(queue.queued).toEqual([]);
    await expect(greet.perform({ at: 2 })).resolves.toBeUndefined();
  });

  it("takes over again on reset from a producer provided since", async () => {
    provideProducer({ perform: async () => {} });
    queue.reset();
    await greet.perform({ at: 1 });
    expect(queue.queued).toHaveLength(1);
  });

  it("records what queueAfterCommit sends, and not what's rolled back", async () => {
    await jobs.queueAfterCommit(db, async (_tx, enqueue) => {
      await enqueue(greet, { at: 1 });
      expect(queue.queued).toEqual([]);
    });
    await expect(
      jobs.queueAfterCommit(db, async (_tx, enqueue) => {
        await enqueue(greet, { at: 2 });
        throw new Error("no");
      }),
    ).rejects.toThrow("no");
    expect(queue.queued).toEqual([{ jobName: "greet", payload: { at: 1 } }]);
  });

  it("fails a queueAfterCommit send", async () => {
    queue.failNext();
    await expect(jobs.queueAfterCommit(db, (_tx, enqueue) => enqueue(greet, { at: 1 }))).rejects.toThrow(
      "The transaction committed",
    );
    expect(queue.queued).toEqual([]);
  });

  it("leaves runJobInline to run the job", async () => {
    runJobInline(greet, () => ({}));
    await greet.perform({ at: 1 });
    expect(handler).toHaveBeenCalledWith({ at: 1 }, {});
    expect(queue.queued).toEqual([]);
  });

  it("gives way to withJobProducer, and to a queue's own producer", async () => {
    const perform = vi.fn<JobProducer["perform"]>(async () => {});
    await withJobProducer({ perform }, () => greet.perform({ at: 1 }));
    const own = createJobQueue({ producer: () => ({ perform }), context: () => ({}) });
    await own.defineJob({ name: "own", handler: async () => {} }).perform({});
    expect(perform).toHaveBeenCalledTimes(2);
    expect(queue.queued).toEqual([]);
  });
});
