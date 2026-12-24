import { afterEach, describe, expect, it, vi } from "vitest";

import { createJobQueue } from "../src/index.js";
import { createSqsWorker } from "../src/sqsWorker.js";

type Command = { constructor: { name: string }; input: Record<string, any> };

/** An SQS that gives out `bodies` once, then has nothing */
function fakeSqs(bodies: string[]) {
  const sent: { type: string; input: Record<string, any> }[] = [];
  let waiting = bodies.map((Body, i) => ({ Body, ReceiptHandle: `r${i}` }));
  const send = vi.fn(async (command: Command) => {
    const type = command.constructor.name;
    sent.push({ type, input: command.input });
    if (type !== "ReceiveMessageCommand") return {};
    const Messages = waiting.slice(0, command.input.MaxNumberOfMessages);
    waiting = waiting.slice(Messages.length);
    return { Messages };
  });
  const of = (type: string) => sent.filter((call) => call.type === `${type}Command`).map((call) => call.input);
  return { client: { send } as never, of };
}

const message = (value: number) => JSON.stringify({ jobName: "record", payload: value });

afterEach(() => vi.restoreAllMocks());

describe("createSqsWorker", () => {
  it("runs jobs and deletes those that succeed, leaving the rest to be given out again", async () => {
    const ran: number[] = [];
    const queue = createJobQueue({ context: () => ({}), onError: () => {} });
    queue.defineJob({ name: "record", handler: async (value: number) => {
      if (value === 2) throw new Error("no");
      ran.push(value);
    } });
    const sqs = fakeSqs([message(1), message(2), message(3)]);
    const worker = createSqsWorker(queue, { queueUrl: "queue", client: sqs.client });

    await worker.start();
    await vi.waitFor(() => expect(sqs.of("DeleteMessage")).toHaveLength(2));
    await worker.stop();

    expect(ran).toEqual([1, 3]);
    expect(sqs.of("DeleteMessage").map((input) => input.ReceiptHandle)).toEqual(["r0", "r2"]);
  });

  it("takes no more than it can run, and finishes what's running before it stops", async () => {
    let finish!: () => void;
    const queue = createJobQueue({ context: () => ({}) });
    queue.defineJob({ name: "record", handler: () => new Promise<void>((resolve) => (finish = resolve)) });
    const sqs = fakeSqs([message(1), message(2)]);
    const worker = createSqsWorker(queue, { queueUrl: "queue", client: sqs.client, concurrency: 1 });

    await worker.start();
    await vi.waitFor(() => expect(finish).toBeDefined());
    let stopped = false;
    const stopping = worker.stop().then(() => (stopped = true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(stopped).toBe(false);
    finish();
    await stopping;

    expect(sqs.of("ReceiveMessage").map((input) => input.MaxNumberOfMessages)).toEqual([1]);
    expect(sqs.of("DeleteMessage")).toHaveLength(1);
  });

  it("gives up on a job that runs too long, leaving its message and taking another", async () => {
    const errors: string[] = [];
    const queue = createJobQueue({ context: () => ({}), onError: (error) => errors.push(String(error)) });
    queue.defineJob({
      name: "record",
      handler: (value: number) => (value === 1 ? new Promise<void>(() => {}) : Promise.resolve()),
    });
    const sqs = fakeSqs([message(1), message(2)]);
    const worker = createSqsWorker(queue, {
      queueUrl: "queue",
      client: sqs.client,
      concurrency: 1,
      timeoutMinutes: 0.001,
    });

    await worker.start();
    await vi.waitFor(() => expect(sqs.of("DeleteMessage")).toHaveLength(1));
    await worker.stop();

    expect(sqs.of("DeleteMessage")[0]!.ReceiptHandle).toBe("r1");
    expect(errors).toEqual([expect.stringContaining("didn't finish within")]);
  });

  it("says when there's no queue to read", async () => {
    vi.stubEnv("JOBS_QUEUE_URL", "");
    await expect(createSqsWorker(createJobQueue({ context: () => ({}) })).start()).rejects.toThrow("JOBS_QUEUE_URL");
    vi.unstubAllEnvs();
  });
});
