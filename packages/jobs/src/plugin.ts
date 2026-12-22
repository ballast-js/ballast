import type { BallastPlugin } from "@ballast-js/core/plugin";

export type JobsPluginOptions = {
  /**
   * A module exporting `jobs`, the queue, with every job registered by importing it. A path starting with `.` is from
   * the app's root.
   */
  queue: string;
  /** The queue's SST name, which its dead-letter queue and alarm are named from. Keep it short: see `jobsQueueInfra`. */
  name?: string;
  consumerTimeoutMinutes?: number;
};

export type JobsDeployOptions = {
  /** An SNS topic told when a job lands in the dead-letter queue: an `$util.Input<string>` */
  alarmTopicArn?: unknown;
  /** What the consumer needs beyond what every function gets */
  function?: Record<string, unknown>;
};

/**
 * For `ballast.config.ts`: background jobs on SQS. `appInfra` creates the queue and its consumer, and gives every
 * function the queue's URL (`JOBS_QUEUE_URL`, with `JOB_ADAPTER` set to `sqs`) and permission to send to it.
 *
 * ```ts
 * jobs({ queue: "./app/jobs" })
 * ```
 */
export function jobs(
  options: JobsPluginOptions,
): BallastPlugin<"jobs", JobsDeployOptions> {
  return {
    name: "jobs",
    resources: {
      load: () => import("@ballast-js/jobs/resources"),
      options,
    },
  };
}
