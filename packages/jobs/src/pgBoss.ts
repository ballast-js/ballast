/**
 * Jobs kept in Postgres, by pg-boss, for an app without SQS. It needs a long-running process to run them, as in a
 * container. pg-boss keeps its tables in a schema of its own (`pgboss`), which `installPgBossQueue` creates and
 * upgrades.
 */
import { secret } from "@ballast-js/config";
import { envSecrets, loadEnv } from "@ballast-js/config/env";
import { Pool, type PoolConfig } from "pg";
import { fromDrizzle, PgBoss, type Clock, type ConstructorOptions, type Db, type DrizzleTransactionLike } from "pg-boss";
import type { JobBackend, JobDispatch, JobMessage, JobProducer, JobQueue, JobTransaction, JobWorker } from "./index.js";

const QUEUE = "ballast_jobs";
/** Where a job goes once it has used up its attempts */
const DEAD_LETTER_QUEUE = "ballast_jobs_dead";

/** As many attempts as SST's queues give a message */
const RETRY_LIMIT = 2;
const RETRY_DELAY_SECONDS = 60;
/** How long a worker can go unheard from before its jobs are given to another. It reports in twice as often. */
const HEARTBEAT_SECONDS = 60;

/**
 * Timers that don't hold a process open. pg-boss keeps some going for as long as it's started, and a producer is never
 * stopped: without this, a web server or worker that had queued a job couldn't exit.
 */
const BACKGROUND_CLOCK: Clock = {
  now: () => Date.now(),
  setTimeout: (run, ms) => setTimeout(run, ms).unref(),
  setInterval: (run, ms) => setInterval(run, ms).unref(),
  clearTimeout: (timer) => clearTimeout(timer as NodeJS.Timeout),
  clearInterval: (timer) => clearInterval(timer as NodeJS.Timeout),
};

export type PgBossOptions = {
  /** Defaults to the `DATABASE_URL` setting */
  connectionString?: string;
  /** The settings for the pool, from the database's URL, for TLS settings and the like */
  poolConfig?: (connectionString: string) => PoolConfig;
};

/** A Drizzle transaction on Postgres, which can run a statement, as SQLite's can't */
function canExecute(transaction: JobTransaction): transaction is JobTransaction & DrizzleTransactionLike {
  return typeof transaction.execute === "function";
}

/** A pg-boss on a pool of our own, so that `poolConfig` applies and idle connections don't hold the process open */
function pgBossClient({ connectionString, poolConfig }: PgBossOptions, max: number, options: ConstructorOptions) {
  const url = connectionString ?? loadEnv({ DATABASE_URL: secret() }, { secrets: envSecrets }).DATABASE_URL;
  const pool = new Pool({ max, allowExitOnIdle: true, ...(poolConfig ? poolConfig(url) : { connectionString: url }) });
  pool.on("error", (error) => console.error("An idle database connection failed:", error));
  const boss = new PgBoss({
    // pg-boss never schedules anything here: sweeps are the worker's
    schedule: false,
    ...options,
    db: { executeSql: (text: string, values?: unknown[]) => pool.query(text, values) },
  });
  // Without a listener, an error in pg-boss's own upkeep would crash the process
  boss.on("error", (error) => console.error("The job queue failed:", error));
  return { boss, pool };
}

export type InstallPgBossQueueOptions = PgBossOptions & {
  /** How long a job may run before it's considered failed. Defaults to 1. */
  timeoutMinutes?: number;
};

/**
 * Creates or upgrades pg-boss's schema, and Ballast's queues in it. Run it before each release, ahead of new code. The
 * database user needs permission to create a schema the first time.
 */
export async function installPgBossQueue({ timeoutMinutes = 1, ...options }: InstallPgBossQueueOptions = {}) {
  const { boss, pool } = pgBossClient(options, 2, { migrate: true, supervise: false });
  try {
    await boss.start();
    const settings = {
      deadLetter: DEAD_LETTER_QUEUE,
      retryLimit: RETRY_LIMIT,
      retryDelay: RETRY_DELAY_SECONDS,
      heartbeatSeconds: HEARTBEAT_SECONDS,
      // The worker gives up on a job at its timeout. This is the backstop, a little later.
      expireInSeconds: Math.ceil(timeoutMinutes * 60) + 60,
    };
    await boss.createQueue(DEAD_LETTER_QUEUE);
    await boss.createQueue(QUEUE, settings);
    // Creating a queue that exists changes nothing, so apply the settings again
    await boss.updateQueue(QUEUE, settings);
    await boss.stop();
  } finally {
    await pool.end();
  }
}

/** Sends the job to the pg-boss queue, for a `createPgBossWorker` to run */
export function pgBossProducer(options: PgBossOptions = {}): JobProducer {
  let started: Promise<ReturnType<typeof pgBossClient>> | undefined;
  const start = async () => {
    const client = pgBossClient(options, 2, { migrate: false, supervise: false, clock: BACKGROUND_CLOCK });
    try {
      await client.boss.start();
    } catch (error) {
      await client.pool.end();
      throw error;
    }
    return client;
  };
  /** `db` is the connection to send on, if not the producer's own */
  async function send({ jobName, payload, delaySeconds }: JobDispatch, db?: Db) {
    // Tried again by the next job if it fails
    started ??= start().catch((error: unknown) => {
      started = undefined;
      throw error;
    });
    const { boss } = await started;
    const message: JobMessage = { jobName, payload };
    await boss.send(QUEUE, message, { ...(delaySeconds === undefined ? {} : { startAfter: delaySeconds }), db });
  }

  return {
    perform: (dispatch) => send(dispatch),
    async performInTransaction(dispatch, transaction) {
      if (!canExecute(transaction)) throw new Error("The pg-boss queue needs a transaction on its Postgres database");
      // Only here, so that drizzle-orm is needed only by an app that queues in a transaction, which has it
      const { sql } = await import("drizzle-orm");
      await send(dispatch, fromDrizzle(transaction, sql));
    },
  };
}

export type PgBossWorkerOptions = PgBossOptions & {
  /** The most jobs to run at once. Defaults to 10. */
  concurrency?: number;
  /**
   * How long a job may run before it's reported as failed and left to be run again. Its code can't be stopped, so it
   * may carry on beside its retry. Defaults to 1.
   */
  timeoutMinutes?: number;
  /** How often to look for jobs when idle. Defaults to 2, and can't be less than 0.5. */
  pollingIntervalSeconds?: number;
};

/**
 * A `JobWorker` for the pg-boss queue, which `installPgBossQueue` has to have created. Import every job module before
 * calling it. A job that fails is retried, and one that keeps failing goes to the `ballast_jobs_dead` queue.
 */
export function createPgBossWorker<TContext>(
  queue: JobQueue<TContext>,
  { concurrency = 10, timeoutMinutes = 1, pollingIntervalSeconds = 2, ...options }: PgBossWorkerOptions = {},
): JobWorker {
  queue.assertUniqueNames();
  let running: ReturnType<typeof pgBossClient> | undefined;

  return {
    async start() {
      if (running) return;
      const client = pgBossClient(options, 5, { migrate: false });
      try {
        await client.boss.start();
        await client.boss.work<JobMessage>(
          QUEUE,
          { localConcurrency: concurrency, batchSize: 1, pollingIntervalSeconds },
          async ([job]) => {
            // The queue reports a failure and rethrows it, which is what has pg-boss retry the job
            await queue.startBatch()(() => job!.data, { timeoutMs: timeoutMinutes * 60_000 });
          },
        );
      } catch (error) {
        await client.boss.stop().catch(() => {});
        await client.pool.end();
        throw error;
      }
      running = client;
    },
    async stop() {
      const client = running;
      if (!client) return;
      running = undefined;
      // Waits for running jobs, which each give up at their timeout
      await client.boss.stop({ timeout: timeoutMinutes * 60_000 + 5000 });
      await client.pool.end();
    },
  };
}

/**
 * pg-boss as a `JobBackend`: `pgBossProducer` and `createPgBossWorker`. `installPgBossQueue` has to have run
 * first.
 */
export function pgBossBackend(options: PgBossOptions = {}): JobBackend<JobWorker> {
  return { producer: pgBossProducer(options), createConsumer: (queue) => createPgBossWorker(queue, options) };
}
