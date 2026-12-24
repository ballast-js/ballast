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
  /**
   * How long a job may run before it's considered failed, and given out again. 1 by default. Lambda stops the job then.
   * A container's worker can't stop code that's running, so it may carry on beside its retry.
   */
  timeoutMinutes?: number;
  /**
   * The most jobs each consumer runs at once: a Lambda, where it can't be more than 10, or a container's worker. 10 by
   * default.
   */
  concurrency?: number;
};

/** For `appInfra`'s `pluginOptions`. A container has no use for these: the app creates its queue and runs its workers. */
export type JobsDeployOptions = {
  /**
   * The queue's SST name, "Jobs" by default, which its dead-letter queue and alarm are named from. **Changing it replaces
   * the queue**, along with whatever is waiting in it. Keep it short: see `jobsQueueInfra` in `@ballast-js/app/sst`.
   */
  name?: string;
  /** The most consumer Lambdas that can run at once, from 2 to 1000. There's no limit without it. */
  maximumConsumers?: number;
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

/** Options that have moved. Ignoring them could replace a deployed queue, so they're refused. */
const MOVED = {
  name: 'appInfra\'s pluginOptions: { jobs: { name } }',
  maximumConcurrency: 'appInfra\'s pluginOptions: { jobs: { maximumConsumers } }',
  consumerTimeoutMinutes: "jobs({ timeoutMinutes })",
};

function queueConsumer(options: JobsPluginOptions): QueueConsumerNeed {
  for (const [option, replacement] of Object.entries(MOVED)) {
    if (option in options) throw new Error(`jobs() no longer takes ${option}: move it to ${replacement}`);
  }
  const { queue, timeoutMinutes, concurrency } = options;
  if (concurrency !== undefined && !(Number.isInteger(concurrency) && concurrency >= 1)) {
    throw new Error(`jobs() needs concurrency to be a whole number of at least 1, not ${concurrency}`);
  }
  const settings = Object.entries({ concurrency, timeoutMinutes }).filter(([, value]) => value !== undefined);
  const workerOptions = settings.length
    ? `, { ${settings.map(([name, value]) => `${name}: ${value}`).join(", ")} }`
    : "";

  return {
    kind: "queueConsumer",
    handlerFile: "jobs",
    urlSetting: "JOBS_QUEUE_URL",
    timeoutMinutes,
    concurrency,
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
      expression: `createSqsWorker(jobs${workerOptions})`,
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
