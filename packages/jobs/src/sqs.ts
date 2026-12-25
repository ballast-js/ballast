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
import type {
  JobProducer,
  JobBackend,
  JobMessage,
  JobQueue,
} from "./index.js";

export type SqsProducerOptions = {
  /** The queue's URL, read on each send. */
  queueUrl: () => string | undefined;
  /** Settings for the SQS client, such as a region. By default the SDK reads them from the environment. */
  clientConfig?: SQSClientConfig;
  /** Replaces the SQS client, for tests. */
  client?: Pick<SQSClient, "send">;
};

/** Sends the job to an SQS queue, for the consumer Lambda to run. For deployed stages. */
export function sqsProducer(options: SqsProducerOptions): JobProducer {
  let client = options.client;
  return {
    async perform({ jobName, payload, delaySeconds }) {
      const queueUrl = options.queueUrl();
      if (!queueUrl) {
        throw new Error(
          `No queue URL is configured; can't enqueue "${jobName}" in this environment`,
        );
      }
      client ??= new SQSClient(options.clientConfig ?? {});
      const message: JobMessage = { jobName, payload };
      await client.send(
        new SendMessageCommand({
          QueueUrl: queueUrl,
          MessageBody: JSON.stringify(message),
          DelaySeconds: delaySeconds,
        }),
      );
    },
  };
}

/**
 * The consumer Lambda's handler for jobs sent by `sqsProducer`. Import every job module before calling it. A failed
 * record is retried on its own, which requires partial batch responses on the event source mapping.
 */
export function createSqsConsumer<TContext>(
  queue: JobQueue<TContext>,
): SQSHandler {
  queue.assertUniqueNames();
  return async (event, context): Promise<SQSBatchResponse> => {
    const runMessage = queue.startBatch();
    // BatchProcessor turns a thrown error into a batch item failure, so the Lambda itself succeeds. The queue has
    // already reported the error by the time it gets here.
    return processPartialResponse(
      event,
      (record: SQSRecord) =>
        runMessage(() => JSON.parse(record.body) as JobMessage),
      new BatchProcessor(EventType.SQS),
      { context },
    );
  };
}

/**
 * SQS as a `JobBackend`: `sqsProducer` and `createSqsConsumer`. The queue gives the consumer Lambda its messages. Setting
 * aside a message that keeps failing is the job of the queue's dead-letter queue, which `sstAppInfra` (or `sstSqsQueueInfra`, from `@ballast-js/app/sst`) creates.
 */
export function sqsBackend(options: SqsProducerOptions): JobBackend<SQSHandler> {
  return { producer: sqsProducer(options), createConsumer: createSqsConsumer };
}
