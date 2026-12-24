/**
 * The SST infrastructure for background work: `jobsQueueInfra` for jobs sent by `sqsProducer` (the queue, its dead-letter
 * queue and alarm, and the consumer subscription) and `sweepsInfra` for scheduled sweeps.
 *
 * Published as TypeScript source, not compiled: `sst` and `aws` are globals that SST generates inside each app, so only
 * the app can type-check this file. Import it dynamically inside `run()` in `sst.config.ts`:
 *
 * ```ts
 * const { jobsQueueInfra } = await import("@ballast-js/app/sst");
 * ```
 *
 * These are plain functions, not a Pulumi component, so that resources keep the URNs of ones declared directly in
 * `sst.config.ts`: adopting it replaces nothing.
 */

import type { SweepSchedules } from "@ballast-js/core/needs";

import { awsSchedule } from "../scheduleExpression.js";

export type JobsQueueInfraOptions = {
  /**
   * The consumer's timeout. The queue's visibility timeout is six times this, AWS's rule of thumb, so a slow job isn't
   * redelivered while still running.
   */
  consumerTimeoutMinutes?: number;
  /**
   * The most consumer Lambdas that can run at once, from 2 to 1000: the event source mapping's maximum concurrency.
   * Without it, a backlog can scale the consumer out until it uses up a database's connections.
   */
  maximumConcurrency?: number;
  /**
   * The most messages each consumer Lambda takes at a time, from 1 to 10, which it runs at once. Lambda takes 10 by
   * default.
   */
  batchSize?: number;
  /**
   * An SNS topic to notify when a job lands in the dead-letter queue. No alarm is created without one, so pass
   * `undefined` for stages that shouldn't page anyone.
   */
  alarmTopicArn?: $util.Input<string>;
  /** Resource options for everything created here, such as a region's provider. */
  opts?: ConstructorParameters<typeof sst.aws.Queue>[2];
};

/**
 * Creates the queues. Pass `queue.url` to whatever enqueues and to the consumer (which may enqueue too), then call
 * `subscribe`.
 *
 * `name` is the queue's SST name; the dead-letter queue is `${name}DLQ`. Keep it short: SST derives the consumer's role
 * and function names from it, and drops the app and stage prefix from names that get too long.
 */
export function jobsQueueInfra(
  name: string,
  { consumerTimeoutMinutes = 1, maximumConcurrency, batchSize, alarmTopicArn, opts }: JobsQueueInfraOptions = {},
) {
  // AWS's limits, checked here so that a wrong one stops the deploy before anything is created
  if (
    maximumConcurrency !== undefined &&
    !(Number.isInteger(maximumConcurrency) && maximumConcurrency >= 2 && maximumConcurrency <= 1000)
  ) {
    throw new Error(`maximumConcurrency has to be a whole number from 2 to 1000, not ${maximumConcurrency}`);
  }

  // More than 10 would need a batching window, which holds jobs back
  if (batchSize !== undefined && !(Number.isInteger(batchSize) && batchSize >= 1 && batchSize <= 10)) {
    throw new Error(`A consumer Lambda's batchSize (jobs()'s concurrency) has to be from 1 to 10, not ${batchSize}`);
  }

  const minutes = (n: number) =>
    n === 1 ? (`${n} minute` as const) : (`${n} minutes` as const);

  const deadLetterQueue = new sst.aws.Queue(`${name}DLQ`, {}, opts);
  const queue = new sst.aws.Queue(
    name,
    {
      visibilityTimeout: minutes(6 * consumerTimeoutMinutes),
      dlq: deadLetterQueue.arn,
    },
    opts,
  );

  // Sentry sees a handler that throws, but not one the Lambda runtime kills (timeout, out of memory) before it can
  // report, so this is what makes either case visible.
  if (alarmTopicArn !== undefined) {
    new aws.cloudwatch.MetricAlarm(
      `${name}DlqNotEmpty`,
      {
        name: `${$app.name}-${$app.stage}-${name}DlqNotEmpty`,
        alarmDescription: `A background job failed all of its attempts and is waiting in the dead-letter queue (${name}DLQ). Inspect and redrive or delete the message.`,
        namespace: "AWS/SQS",
        metricName: "ApproximateNumberOfMessagesVisible",
        dimensions: { QueueName: deadLetterQueue.nodes.queue.name },
        statistic: "Maximum",
        // SQS publishes this metric every minute; five minutes keeps a single check from flapping.
        period: 300,
        evaluationPeriods: 1,
        threshold: 0,
        comparisonOperator: "GreaterThanThreshold",
        // An idle queue may publish no datapoints at all, which is the healthy case.
        treatMissingData: "notBreaching",
        alarmActions: [alarmTopicArn],
        okActions: [alarmTopicArn],
      },
      opts,
    );
  }

  return {
    queue,
    deadLetterQueue,
    /**
     * Subscribes the consumer Lambda, with the timeout the queue was sized for and partial batch responses on. Without
     * those, Lambda ignores the list of failed records and failed messages are deleted.
     *
     * `consumerOpts` are resource options for the consumer, such as `dependsOn` a migration so that it doesn't run new
     * code against the old schema. It already gets the queue's provider.
     */
    subscribe: (
      consumer: Omit<sst.aws.FunctionArgs, "timeout">,
      consumerOpts?: ConstructorParameters<typeof sst.aws.Function>[2],
    ) =>
      queue.subscribe(
        { ...consumer, timeout: minutes(consumerTimeoutMinutes) },
        {
          batch: { ...(batchSize === undefined ? {} : { size: batchSize }), partialResponses: true },
          ...(maximumConcurrency === undefined
            ? {}
            : { transform: { eventSourceMapping: { scalingConfig: { maximumConcurrency } } } }),
        },
        consumerOpts,
      ),
  };
}

export type SweepsInfraOptions = {
  /** The directory holding a `<sweep name>.ts` per sweep, each exporting `handler`. */
  handlerDir: string;
  /** The `handler` for a sweep's Lambda, in place of the one in `handlerDir` */
  handler?: (name: string) => string;
  /** What every sweep's Lambda gets: runtime, environment, permissions and so on. */
  function?: Omit<sst.aws.FunctionArgs, "handler">;
  /**
   * Resource options for every cron, such as a region's provider. Sweeps that need a migrated schema should
   * `dependsOn` the migration here, or a deploy can run new code against the old one.
   */
  opts?: ConstructorParameters<typeof sst.aws.CronV2>[2];
};

/** Creates a cron and its Lambda for each sweep, named by `sweepResourceName`. */
export function sweepsInfra(
  schedules: SweepSchedules,
  { handlerDir, handler, function: functionArgs, opts }: SweepsInfraOptions,
) {
  // Translated before anything is created, so that a schedule AWS can't express stops the deploy
  const translated = Object.entries(schedules).map(([name, schedule]) => [name, awsSchedule(name, schedule)] as const);
  return translated.map(
    ([name, schedule]) =>
      new sst.aws.CronV2(
        sweepResourceName(name),
        {
          schedule,
          function: {
            ...functionArgs,
            handler: handler?.(name) ?? `${handlerDir}/${name}.handler`,
          },
        },
        opts,
      ),
  );
}

/**
 * The name of a sweep's cron in the infrastructure, e.g. "expire-holds" becomes "ExpireHolds". Changing how it's derived
 * would replace every deployed sweep.
 */
export function sweepResourceName(name: string): string {
  return name
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("");
}
