import type { QueueConsumerNeed } from "@ballast-js/core/needs";
import type { BallastPlugin } from "@ballast-js/core/plugin";
import { jobsSettings } from "./settings.js";
import type { SweepSchedules } from "./sweeps.js";

export type JobsPluginOptions = {
  /**
   * A module exporting `jobs`, the queue, with every job registered by importing it. A path starting with `.` is from
   * the app's root.
   */
  queue: string;
  /** The queue's SST name, which its dead-letter queue and alarm are named from. Keep it short: see `jobsQueueInfra` in `@ballast-js/app/sst`. */
  name?: string;
  consumerTimeoutMinutes?: number;
  /** The most consumer Lambdas that can run at once, from 2 to 1000. There's no limit without it. */
  maximumConcurrency?: number;
};

export type JobsDeployOptions = {
  /** An SNS topic told when a job lands in the dead-letter queue: an `$util.Input<string>` */
  alarmTopicArn?: unknown;
  /** What the consumer needs beyond what every function gets */
  function?: Record<string, unknown>;
};

/**
 * For `ballast.config.ts`: background jobs on SQS. `appInfra` creates the queue and its consumer, and gives every
 * function the queue's URL (`JOBS_QUEUE_URL`) and permission to send to it. In the web server and in each Lambda it
 * generates, it also provides the producer, so the app's queue needs none.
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
    settings: jobsSettings,
    server: { module: "@ballast-js/jobs/runtime" },
    lambda: { module: "@ballast-js/jobs/runtime" },
    needs: [queueConsumer(options)],
  };
}

function queueConsumer({
  queue,
  name = "Jobs",
  consumerTimeoutMinutes,
  maximumConcurrency,
}: JobsPluginOptions): QueueConsumerNeed {
  return {
    kind: "queueConsumer",
    queue: name,
    handlerFile: "jobs",
    urlSetting: "JOBS_QUEUE_URL",
    timeoutMinutes: consumerTimeoutMinutes,
    maximumConcurrency,
    lambda: {
      imports: [
        { names: "{ createSqsConsumer }", from: "@ballast-js/jobs/sqs" },
        { names: "{ jobs }", from: queue },
      ],
      expression: "createSqsConsumer(jobs)",
    },
    node: {
      imports: [
        { names: "{ createSqsWorker }", from: "@ballast-js/jobs/sqs-worker" },
        { names: "{ jobs }", from: queue },
      ],
      expression: "createSqsWorker(jobs)",
    },
  };
}

export type SweepsPluginOptions = {
  /** Each sweep's schedule, under its name */
  schedules: SweepSchedules;
  /**
   * The directory holding a `<sweep name>.ts` per sweep, each exporting `handler`, as `createDefineSweep` makes one.
   * It's from the app's root.
   */
  handlerDir: string;
};

export type SweepsDeployOptions = {
  /** What every sweep needs beyond what every function gets */
  function?: Record<string, unknown>;
};

/**
 * For `ballast.config.ts`: scheduled sweeps. `appInfra` creates a cron and a Lambda for each.
 *
 * ```ts
 * import { SWEEPS } from "./app/handlers/sweeps";
 *
 * sweeps({ schedules: SWEEPS, handlerDir: "app/handlers" })
 * ```
 */
export function sweeps(
  options: SweepsPluginOptions,
): BallastPlugin<"sweeps", SweepsDeployOptions> {
  return {
    name: "sweeps",
    needs: [{ kind: "schedules", ...options }],
  };
}
