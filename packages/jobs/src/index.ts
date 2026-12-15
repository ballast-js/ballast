import {
  BatchProcessor,
  EventType,
  processPartialResponse,
} from "@aws-lambda-powertools/batch";
import {
  SendMessageCommand,
  SQSClient,
  type SQSClientConfig,
} from "@aws-sdk/client-sqs";
import type { SQSBatchResponse, SQSHandler, SQSRecord } from "aws-lambda";

/**
 * How `perform()` runs a job; one explicit setting per environment (like Rails' `config.active_job.queue_adapter`):
 *   "async" - run the job right away, in-process, without making the caller wait (local development)
 *   "test"  - do nothing; a test that wants the job's behavior calls `job.handler()` or `job.enqueue()` itself
 *   "sqs"   - send a message to the queue for the consumer Lambda to pick up (deployed stages)
 */
export type JobAdapter = "async" | "test" | "sqs";

export type JobErrorInfo = {
  /** Unknown when a message couldn't be parsed. */
  jobName: string | undefined;
  /** Where it failed: in-process under "async", or in the consumer Lambda. */
  source: "async" | "consumer";
};

export type JobQueueOptions<TContext> = {
  /** Read on every call, so tests can change it. A plain environment variable is fine: the value is checked. */
  adapter: () => string | undefined;
  /** The queue's URL, needed only to enqueue. */
  queueUrl: () => string | undefined;
  /**
   * Builds what handlers depend on (database, mail, API clients). Called once per consumer batch, and once per
   * `perform()` under "async". Memoize inside it if building is expensive.
   */
  context: () => TContext | Promise<TContext>;
  /**
   * A job failed in the consumer or under "async". Defaults to `console.error`; report to your error tracker here.
   * Under the consumer the record still fails and is retried, whatever this does.
   */
  onError?: (error: unknown, info: JobErrorInfo) => void;
  /** Settings for the SQS client, such as a region. By default the SDK reads them from the environment. */
  sqsClientConfig?: SQSClientConfig;
  /** Replaces the SQS client, for tests. */
  sqsClient?: Pick<SQSClient, "send">;
};

export type JobDefinition<TPayload, TContext> = {
  /** Unique across the queue's jobs: it's the dispatch key on the shared queue. */
  name: string;
  handler: (payload: TPayload, ctx: TContext) => Promise<void>;
  /** SQS's DelaySeconds. Applies only under "sqs"; the other adapters don't wait. */
  delaySeconds?: number;
};

export type Job<TPayload, TContext> = {
  name: string;
  /** The job's logic, so tests can call it directly with their own context. */
  handler: (payload: TPayload, ctx: TContext) => Promise<void>;
  /** Always sends the SQS message, whatever the adapter is. */
  enqueue: (payload: TPayload) => Promise<void>;
  /**
   * The call site everywhere else in the app: does whatever the adapter says. It never makes the caller wait for the
   * job itself to finish.
   */
  perform: (payload: TPayload) => Promise<void>;
};

export type JobQueue<TContext> = {
  /**
   * Defines a job. Delivery is at-least-once, so a handler has to tolerate running twice, and should read the state it
   * needs from the database rather than trust the payload to still be current. Payloads travel as JSON.
   */
  defineJob: <TPayload>(
    definition: JobDefinition<TPayload, TContext>,
  ) => Job<TPayload, TContext>;
  /** Runs the named job's handler. Throws for a name no job has. */
  dispatchJob: (
    jobName: string,
    payload: unknown,
    ctx: TContext,
  ) => Promise<void>;
  /**
   * The consumer Lambda's handler. Import every job module before calling it. A failed record is retried on its own,
   * which requires partial batch responses on the event source mapping.
   */
  createConsumer: () => SQSHandler;
};

/**
 * Background jobs that share one SQS queue. Call it once per app:
 *
 * ```ts
 * export const { defineJob, createConsumer } = createJobQueue({ adapter, queueUrl, context });
 * ```
 */
export function createJobQueue<TContext>(
  options: JobQueueOptions<TContext>,
): JobQueue<TContext> {
  type Registered = (payload: unknown, ctx: TContext) => Promise<void>;
  const registry = new Map<string, Registered>();
  const duplicates = new Set<string>();
  let sqs: Pick<SQSClient, "send"> | undefined = options.sqsClient;

  const {
    onError = (error, { jobName, source }) =>
      console.error(`Job "${jobName}" failed (${source}):`, error),
  } = options;

  function report(error: unknown, info: JobErrorInfo) {
    try {
      onError(error, info);
    } catch (reportingError) {
      // A broken reporter must not hide the job's own failure.
      console.error("Job error reporting failed:", reportingError, error);
    }
  }

  function adapter(): JobAdapter {
    const value = options.adapter();
    if (value === "async" || value === "test" || value === "sqs") return value;
    throw new Error(
      `The job adapter must be "async", "test" or "sqs" (got ${JSON.stringify(value)})`,
    );
  }

  async function dispatchJob(
    jobName: string,
    payload: unknown,
    ctx: TContext,
  ) {
    const handler = registry.get(jobName);
    // Not skipped: it's a deploy-ordering bug or a renamed job with a message in flight, which should reach the
    // error tracker and the dead-letter queue.
    if (!handler) {
      throw new Error(`No job registered for name "${jobName}"; can't dispatch`);
    }
    await handler(payload, ctx);
  }

  function defineJob<TPayload>(
    definition: JobDefinition<TPayload, TContext>,
  ): Job<TPayload, TContext> {
    const { name, handler, delaySeconds } = definition;
    // A duplicate is reported by createConsumer() rather than thrown here: a dev server's hot reload re-runs a job
    // module against the same queue, which is not a mistake.
    if (registry.has(name)) duplicates.add(name);
    // The one place the payload type is erased: a message body is only matched to a job by name at run time.
    registry.set(name, (payload, ctx) => handler(payload as TPayload, ctx));

    async function enqueue(payload: TPayload) {
      const queueUrl = options.queueUrl();
      if (!queueUrl) {
        throw new Error(
          `No queue URL is configured; can't enqueue "${name}" in this environment`,
        );
      }
      sqs ??= new SQSClient(options.sqsClientConfig ?? {});
      await sqs.send(
        new SendMessageCommand({
          QueueUrl: queueUrl,
          MessageBody: JSON.stringify({ jobName: name, payload }),
          DelaySeconds: delaySeconds,
        }),
      );
    }

    async function perform(payload: TPayload) {
      const mode = adapter();
      if (mode === "test") return;
      if (mode === "sqs") return enqueue(payload);
      // The context is built inside the chain, so a failure to build it is the job's failure, not the caller's.
      void Promise.resolve()
        .then(async () => handler(payload, await options.context()))
        .catch((error: unknown) =>
          report(error, { jobName: name, source: "async" }),
        );
    }

    return { name, handler, enqueue, perform };
  }

  function createConsumer(): SQSHandler {
    if (duplicates.size > 0) {
      throw new Error(
        `More than one job is named ${[...duplicates].map((n) => `"${n}"`).join(", ")}`,
      );
    }
    return async (event, lambdaContext): Promise<SQSBatchResponse> => {
      let built: Promise<TContext> | undefined;
      const context = () =>
        (built ??= Promise.resolve().then(() => options.context()));

      async function handleRecord(record: SQSRecord) {
        let jobName: string | undefined;
        try {
          const message = JSON.parse(record.body) as {
            jobName: string;
            payload: unknown;
          };
          jobName = message.jobName;
          await dispatchJob(jobName, message.payload, await context());
        } catch (error) {
          // BatchProcessor turns a thrown error into a batch item failure, so the Lambda itself succeeds and a
          // wrapper around it would never see the error. Report it here, then rethrow so SQS retries this record.
          report(error, { jobName, source: "consumer" });
          throw error;
        }
      }

      return processPartialResponse(
        event,
        handleRecord,
        new BatchProcessor(EventType.SQS),
        { context: lambdaContext },
      );
    };
  }

  return { defineJob, dispatchJob, createConsumer };
}
