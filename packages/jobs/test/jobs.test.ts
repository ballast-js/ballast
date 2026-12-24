import { SendMessageCommand } from "@aws-sdk/client-sqs";
import type { Context, SQSBatchResponse, SQSEvent, SQSHandler } from "aws-lambda";
import { afterEach, describe, expect, it, vi } from "vitest";
import { asyncProducer, createJobQueue, testProducer, type JobProducer, type JobDispatch, type JobQueueOptions } from "../src/index.js";
import { createSqsConsumer, sqsProducer, sqsBackend } from "../src/sqs.js";

type Ctx = { greeting: string };

function setup(overrides: Partial<JobQueueOptions<Ctx>> = {}) {
  const env = { producer: "test" as "async" | "test" | "sqs", queueUrl: "https://sqs.test/queue" as string | undefined };
  const send = vi.fn<(command: SendMessageCommand) => Promise<object>>(async () => ({}));
  const onError = vi.fn<NonNullable<JobQueueOptions<Ctx>["onError"]>>();
  const context = vi.fn<() => Ctx>(() => ({ greeting: "hi" }));
  const producers: Record<typeof env.producer, JobProducer> = {
    async: asyncProducer(),
    test: testProducer(),
    sqs: sqsProducer({ queueUrl: () => env.queueUrl, client: { send: send as never } }),
  };
  const queue = createJobQueue<Ctx>({
    producer: () => producers[env.producer],
    context,
    onError,
    ...overrides,
  });
  return { ...queue, queue, env, send, onError, context };
}

const event = (...bodies: (object | string)[]): SQSEvent => ({
  Records: bodies.map((body, i) => ({
    messageId: `m${i}`,
    body: typeof body === "string" ? body : JSON.stringify(body),
  })) as SQSEvent["Records"],
});

const invoke = async (handler: SQSHandler, sqsEvent: SQSEvent) =>
  (await handler(sqsEvent, {} as Context, () => {})) as SQSBatchResponse;

const tick = () => new Promise((resolve) => setImmediate(resolve));

afterEach(() => vi.restoreAllMocks());

describe("perform", () => {
  it('does nothing under "test"', async () => {
    const q = setup();
    const handler = vi.fn<(p: string, c: Ctx) => Promise<void>>();
    await q.defineJob({ name: "a", handler }).perform("x");
    await tick();
    expect(handler).not.toHaveBeenCalled();
    expect(q.send).not.toHaveBeenCalled();
  });

  it('runs the handler without making the caller wait under "async"', async () => {
    const q = setup();
    q.env.producer = "async";
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => (finish = resolve));
    const done: string[] = [];
    const job = q.defineJob<string>({
      name: "a",
      async handler(p, c) {
        await gate;
        done.push(`${c.greeting} ${p}`);
      },
    });
    await job.perform("x");
    expect(done).toEqual([]);
    finish();
    await tick();
    expect(done).toEqual(["hi x"]);
  });

  it('reports a failing handler under "async" instead of rejecting', async () => {
    const q = setup();
    q.env.producer = "async";
    const job = q.defineJob({ name: "boom", handler: async () => { throw new Error("no"); } });
    await expect(job.perform(null)).resolves.toBeUndefined();
    await tick();
    expect(q.onError).toHaveBeenCalledWith(expect.any(Error), { jobName: "boom", source: "perform" });
  });

  it('reports a context that can\'t be built under "async" instead of failing the caller', async () => {
    const q = setup({ context: () => { throw new Error("no credentials"); } });
    q.env.producer = "async";
    const job = q.defineJob({ name: "a", handler: async () => {} });
    await expect(job.perform(null)).resolves.toBeUndefined();
    await tick();
    expect(q.onError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "no credentials" }),
      { jobName: "a", source: "perform" },
    );
  });

  it('sends the job\'s name, payload and delay under "sqs"', async () => {
    const q = setup();
    q.env.producer = "sqs";
    const handler = vi.fn<(p: { id: number }, c: Ctx) => Promise<void>>();
    await q.defineJob({ name: "a", delaySeconds: 42, handler }).perform({ id: 7 });
    expect(handler).not.toHaveBeenCalled();
    expect(q.send.mock.calls[0]?.[0].input).toEqual({
      QueueUrl: "https://sqs.test/queue",
      MessageBody: JSON.stringify({ jobName: "a", payload: { id: 7 } }),
      DelaySeconds: 42,
    });
  });

  it('rejects under "sqs" when there is no queue', async () => {
    const q = setup();
    q.env.producer = "sqs";
    q.env.queueUrl = undefined;
    const job = q.defineJob({ name: "a", handler: async () => {} });
    await expect(job.perform(null)).rejects.toThrow(/No queue URL/);
  });

  it("rejects when no producer is configured", async () => {
    const q = setup({ producer: () => undefined });
    const job = q.defineJob({ name: "a", handler: async () => {} });
    await expect(job.perform(null)).rejects.toThrow(/No job producer/);
  });

  it("hands a custom producer everything it needs to queue or run the job", async () => {
    let seen: JobDispatch | undefined;
    const q = setup({ producer: () => ({ perform: async (d) => void (seen = d) }) });
    const handler = vi.fn<(p: number, c: Ctx) => Promise<void>>();
    await q.defineJob({ name: "a", delaySeconds: 5, handler }).perform(3);
    expect(seen).toMatchObject({ jobName: "a", payload: 3, delaySeconds: 5 });
    expect(handler).not.toHaveBeenCalled();
    await seen?.run();
    expect(handler).toHaveBeenCalledWith(3, { greeting: "hi" });
    seen?.reportError("later");
    expect(q.onError).toHaveBeenCalledWith("later", { jobName: "a", source: "perform" });
  });
});

describe("createSqsConsumer", () => {
  it("routes each message to its job, building the context once per batch", async () => {
    const q = setup();
    const seen: string[] = [];
    q.defineJob<number>({ name: "a", handler: async (p, c) => void seen.push(`a ${p} ${c.greeting}`) });
    q.defineJob<number>({ name: "b", handler: async (p) => void seen.push(`b ${p}`) });
    const result = await invoke(createSqsConsumer(q.queue), event({ jobName: "a", payload: 1 }, { jobName: "b", payload: 2 }));
    expect(result.batchItemFailures).toEqual([]);
    expect(seen).toEqual(["a 1 hi", "b 2"]);
    expect(q.context).toHaveBeenCalledTimes(1);
  });

  it("fails only the records that failed, and reports each", async () => {
    const q = setup();
    q.defineJob<boolean>({
      name: "a",
      async handler(fail) {
        if (fail) throw new Error("bad record");
      },
    });
    const result = await invoke(
      createSqsConsumer(q.queue),
      event({ jobName: "a", payload: false }, { jobName: "a", payload: true }, { jobName: "gone", payload: 1 }, "not json"),
    );
    // Records run concurrently, so the order of failures isn't meaningful.
    expect(result.batchItemFailures.map((f) => f.itemIdentifier).sort()).toEqual(["m1", "m2", "m3"]);
    expect(q.onError.mock.calls.map(([, info]) => String(info.jobName)).sort()).toEqual(["a", "gone", "undefined"]);
  });

  it("still fails the record when the error reporter throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const q = setup({ onError: () => { throw new Error("tracker down"); } });
    q.defineJob<boolean>({ name: "a", handler: async (fail) => { if (fail) throw new Error("x"); } });
    const result = await invoke(createSqsConsumer(q.queue), event({ jobName: "a", payload: false }, { jobName: "a", payload: true }));
    expect(result.batchItemFailures).toEqual([{ itemIdentifier: "m1" }]);
  });

  it("refuses to start with two jobs of the same name, though defining them is allowed", () => {
    const q = setup();
    q.defineJob({ name: "a", handler: async () => {} });
    expect(() => q.defineJob({ name: "a", handler: async () => {} })).not.toThrow();
    expect(() => createSqsConsumer(q.queue)).toThrow(/"a"/);
  });

  it("is half of the SQS backend, with the producer that sends to it", async () => {
    const send = vi.fn<(command: SendMessageCommand) => Promise<object>>(async () => ({}));
    const backend = sqsBackend({ queueUrl: () => "https://sqs.test/queue", client: { send: send as never } });
    const q = setup({ producer: () => backend.producer });
    const seen: number[] = [];
    await q.defineJob<number>({ name: "a", handler: async (p) => void seen.push(p) }).perform(1);
    await invoke(backend.createConsumer(q.queue), event(send.mock.calls[0]![0].input.MessageBody!));
    expect(seen).toEqual([1]);
  });

  it("keeps queues' jobs apart", async () => {
    const one = setup();
    const two = setup();
    one.defineJob({ name: "a", handler: async () => {} });
    await expect(two.dispatchJob("a", null, { greeting: "hi" })).rejects.toThrow(/No job registered/);
  });
});
