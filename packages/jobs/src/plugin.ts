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

/** For `sstAppInfra`'s `pluginOptions`. A container has no use for these: the app creates its queue and runs its workers. */
export type SqsJobsDeployOptions = {
  /**
   * The queue's SST name, "Jobs" by default, which its dead-letter queue and alarm are named from. **Changing it replaces
   * the queue**, along with whatever is waiting in it. Keep it short: see `sstSqsQueueInfra` in `@ballast-js/app/sst`.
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
 * For `ballast.config.ts`: background jobs on SQS. `sstAppInfra` creates the queue and its consumer, and gives every
 * function the queue's URL (`JOBS_QUEUE_URL`) and permission to send to it. In the web server and in each Lambda it
 * generates, it also provides the producer, so the app's queue needs none.
 *
 * ```ts
 * sqsJobs({ queue: "./app/jobs" })
 * ```
 */
export function sqsJobs(
  options: JobsPluginOptions,
): BallastPlugin<"jobs", SqsJobsDeployOptions> {
  return {
    name: "jobs",
    settings: jobsSettings,
    server: { module: "@ballast-js/jobs/sqs-runtime" },
    lambda: { module: "@ballast-js/jobs/sqs-runtime" },
    needs: [queueConsumer(options)],
  };
}

/** Options that have moved. Ignoring them could replace a deployed queue, so they're refused. */
const MOVED = {
  name: 'sstAppInfra\'s pluginOptions: { jobs: { name } }',
  maximumConcurrency: 'sstAppInfra\'s pluginOptions: { jobs: { maximumConsumers } }',
  consumerTimeoutMinutes: "sqsJobs({ timeoutMinutes })",
};

export type PgBossJobsPluginOptions = JobsPluginOptions & {
  /**
   * A module whose default export takes the database's URL and returns the settings for the queue's pools (a
   * `PoolConfig` from `pg`), for TLS settings and the like. Without it, `DATABASE_URL` is used as it is. A path starting
   * with `.` is from the app's root.
   */
  poolConfig?: string;
};

/**
 * For `ballast.config.ts`, in place of `sqsJobs()`: background jobs kept in the app's Postgres database, by pg-boss. Only
 * for an app that runs in a container, whose release step creates the queue and whose worker runs the jobs.
 *
 * ```ts
 * pgBossJobs({ queue: "./app/jobs" })
 * ```
 */
export function pgBossJobs({ poolConfig, ...options }: PgBossJobsPluginOptions): BallastPlugin<"jobs", SqsJobsDeployOptions> {
  const { queue, timeoutMinutes, concurrency } = checked(options);
  const runtime = { module: "@ballast-js/jobs/pg-boss-runtime", ...(poolConfig ? { options: poolConfig } : {}) };
  const poolImports = poolConfig ? [{ names: "poolConfig", from: poolConfig }] : [];
  /** `factory(...)`, passing it what's been given */
  const call = (factory: string, properties: Record<string, number | undefined>, first = "") => {
    const given = [
      ...(poolConfig ? ["poolConfig"] : []),
      ...Object.entries(properties).flatMap(([name, value]) => (value === undefined ? [] : [`${name}: ${value}`])),
    ];
    const all = [first, given.length ? `{ ${given.join(", ")} }` : ""].filter(Boolean);
    return `${factory}(${all.join(", ")})`;
  };
  return {
    name: "jobs",
    server: runtime,
    lambda: runtime,
    needs: [
      {
        kind: "queueConsumer",
        handlerFile: "jobs",
        timeoutMinutes,
        concurrency,
        release: {
          imports: [{ names: "{ pgBossQueueRelease }", from: "@ballast-js/jobs/pg-boss-runtime" }, ...poolImports],
          expression: call("pgBossQueueRelease", { timeoutMinutes }),
        },
        node: {
          imports: [
            { names: "{ createPgBossWorker }", from: "@ballast-js/jobs/pg-boss" },
            { names: "{ jobs }", from: queue },
            ...poolImports,
          ],
          expression: call("createPgBossWorker", { concurrency, timeoutMinutes }, "jobs"),
        },
      },
    ],
  };
}

/** Refuses what can't be used, naming the option */
function checked(options: JobsPluginOptions): JobsPluginOptions {
  const { concurrency } = options;
  if (concurrency !== undefined && !(Number.isInteger(concurrency) && concurrency >= 1)) {
    throw new Error(`The jobs plugin needs concurrency to be a whole number of at least 1, not ${concurrency}`);
  }
  return options;
}

function queueConsumer(options: JobsPluginOptions): QueueConsumerNeed {
  for (const [option, replacement] of Object.entries(MOVED)) {
    if (option in options) throw new Error(`sqsJobs() no longer takes ${option}: move it to ${replacement}`);
  }
  const { queue, timeoutMinutes, concurrency } = checked(options);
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
 * For `ballast.config.ts`: scheduled sweeps. `sstAppInfra` creates a cron and a Lambda for each.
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
