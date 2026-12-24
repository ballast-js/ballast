/** SQS for a long-running process: it fetches its own messages, rather than being given them as a Lambda is */
import {
  ChangeMessageVisibilityCommand,
  DeleteMessageCommand,
  ReceiveMessageCommand,
  SQSClient,
  type Message,
  type SQSClientConfig,
} from "@aws-sdk/client-sqs";
import { parseEnv } from "@ballast-js/config";
import type { JobMessage, JobQueue, JobWorker } from "./index.js";
import { jobsSettings } from "./settings.js";

export type SqsWorkerOptions = {
  /** The queue's URL. Defaults to the `JOBS_QUEUE_URL` setting. */
  queueUrl?: string;
  /** The most jobs to run at once. Defaults to 10. */
  concurrency?: number;
  /**
   * How long a job may run before it's reported as failed and left for the queue to give out again. Its code can't be
   * stopped, so it may carry on beside its retry. Defaults to 1.
   */
  timeoutMinutes?: number;
  /**
   * How long a message is hidden from other workers. The worker keeps extending it while the job runs, so this is only
   * how soon a failed job, or one whose worker died, is run again. Defaults to 60.
   */
  visibilityTimeoutSeconds?: number;
  /** Settings for the SQS client, such as a region. By default the SDK reads them from the environment. */
  clientConfig?: SQSClientConfig;
  /** Replaces the SQS client, for tests. */
  client?: Pick<SQSClient, "send">;
};

/** How long to wait after failing to fetch, before trying again */
const RETRY_MS = 5000;

/**
 * A `JobWorker` for an SQS queue. Import every job module before calling it.
 *
 * A job that fails is left on the queue, which gives it out again. **Give the queue a redrive policy**, so that one that
 * keeps failing goes to a dead-letter queue rather than being retried forever.
 */
export function createSqsWorker<TContext>(queue: JobQueue<TContext>, options: SqsWorkerOptions = {}): JobWorker {
  queue.assertUniqueNames();
  const { concurrency = 10, timeoutMinutes = 1, visibilityTimeoutSeconds = 60 } = options;
  let client = options.client;
  let stopping: AbortController | undefined;
  let polling: Promise<void> | undefined;
  const running = new Set<Promise<void>>();

  async function handle(queueUrl: string, message: Message, run: ReturnType<JobQueue<TContext>["startBatch"]>) {
    const target = { QueueUrl: queueUrl, ReceiptHandle: message.ReceiptHandle };
    const heartbeat = setInterval(
      () => {
        client!
          .send(new ChangeMessageVisibilityCommand({ ...target, VisibilityTimeout: visibilityTimeoutSeconds }))
          .catch((error: unknown) => console.error("Couldn't keep a running job's message hidden:", error));
      },
      (visibilityTimeoutSeconds * 1000) / 2,
    );
    try {
      await run(() => JSON.parse(message.Body ?? "") as JobMessage, { timeoutMs: timeoutMinutes * 60_000 });
    } catch {
      return; // The queue has reported it. The message comes back once it's visible again.
    } finally {
      clearInterval(heartbeat);
    }
    try {
      await client!.send(new DeleteMessageCommand(target));
    } catch (error) {
      console.error("Couldn't delete a finished job's message, so it will run again:", error);
    }
  }

  async function poll(queueUrl: string, signal: AbortSignal) {
    while (!signal.aborted) {
      if (running.size >= concurrency) {
        await Promise.race(running);
        continue;
      }
      try {
        const { Messages = [] } = await client!.send(
          new ReceiveMessageCommand({
            QueueUrl: queueUrl,
            MaxNumberOfMessages: Math.min(10, concurrency - running.size),
            WaitTimeSeconds: 20,
            VisibilityTimeout: visibilityTimeoutSeconds,
          }),
          { abortSignal: signal },
        );
        if (Messages.length === 0) {
          // A long poll has already waited, but not every queue makes it one
          await pause(100, signal);
          continue;
        }
        const run = queue.startBatch();
        for (const message of Messages) {
          const job: Promise<void> = handle(queueUrl, message, run).finally(() => running.delete(job));
          running.add(job);
        }
      } catch (error) {
        if (signal.aborted) return;
        console.error("Couldn't fetch jobs:", error);
        await pause(RETRY_MS, signal);
      }
    }
  }

  return {
    async start() {
      if (polling) return;
      const queueUrl = options.queueUrl ?? parseEnv(jobsSettings, process.env).JOBS_QUEUE_URL;
      if (!queueUrl) throw new Error("No queue URL is configured: set JOBS_QUEUE_URL");
      client ??= new SQSClient(options.clientConfig ?? {});
      stopping = new AbortController();
      polling = poll(queueUrl, stopping.signal);
    },
    async stop() {
      stopping?.abort();
      await polling;
      await Promise.all(running);
      polling = undefined;
    },
  };
}

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });
}
