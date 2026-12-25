import { afterEach, describe, expect, it, vi } from "vitest";
import { createJobQueue, type JobDispatch } from "../src/index.js";
import { defaultProducer, provideProducer } from "../src/defaultProducer.js";
import sqsJobsRuntime from "../src/sqsRuntime.js";

const tick = () => new Promise((resolve) => setImmediate(resolve));

function setup() {
  const queue = createJobQueue({ context: () => ({}) });
  const handler = vi.fn<() => Promise<void>>(async () => {});
  return { job: queue.defineJob({ name: "a", handler }), handler };
}

afterEach(() => {
  provideProducer(undefined);
  vi.unstubAllEnvs();
});

describe("a queue with no producer of its own", () => {
  it("does nothing in tests", async () => {
    const { job, handler } = setup();
    await job.perform(null);
    await tick();
    expect(handler).not.toHaveBeenCalled();
  });

  it("runs the job in-process in local development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const { job, handler } = setup();
    await job.perform(null);
    await tick();
    expect(handler).toHaveBeenCalledOnce();
  });

  it.each(["JOBS_QUEUE_URL", "AWS_LAMBDA_FUNCTION_NAME"])(
    "rejects when deployed (%s) and nothing provided a producer",
    async (name) => {
      vi.stubEnv(name, "something");
      const { job, handler } = setup();
      await expect(job.perform(null)).rejects.toThrow(/Nothing has provided a job producer/);
      expect(handler).not.toHaveBeenCalled();
    },
  );

  it("uses the one provided", async () => {
    const perform = vi.fn<(dispatch: JobDispatch) => Promise<void>>(async () => {});
    provideProducer({ perform });
    await setup().job.perform(1);
    expect(perform).toHaveBeenCalledWith(expect.objectContaining({ jobName: "a", payload: 1 }));
  });
});

describe("the plugin's runtime", () => {
  it("provides the SQS producer where there's a queue", () => {
    vi.stubEnv("JOBS_QUEUE_URL", "https://sqs.test/queue");
    expect(sqsJobsRuntime()).toEqual({});
    expect(() => defaultProducer()).not.toThrow();
  });

  it("provides nothing where there isn't one", async () => {
    vi.stubEnv("NODE_ENV", "development");
    sqsJobsRuntime();
    const { job, handler } = setup();
    await job.perform(null);
    await tick();
    expect(handler).toHaveBeenCalledOnce();
  });
});
