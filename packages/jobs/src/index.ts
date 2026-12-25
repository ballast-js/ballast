import { defaultProducer } from "./defaultProducer.js";

export { asyncProducer, testProducer } from "./producers.js";

/**
 * How `perform()` runs a job: what sends it to the queue, or runs it in-process. In a Ballast app, the `sqsJobs()` plugin
 * provides it. `asyncProducer()` and `testProducer()` are here; `sqsProducer()` is in `@ballast-js/jobs/sqs`. A queue's
 * producer is one half of a `JobBackend`.
 */
export type JobProducer = {
  /**
   * Arrange for the job to run. Must not make the caller wait for the job itself. Reject if the job couldn't be
   * handed off; report failures that happen afterwards with `dispatch.reportError`.
   */
  perform: (dispatch: JobDispatch) => Promise<void>;
  /**
   * For a queue kept in the app's own database: put the job on it as part of `transaction`, so that it's queued if and
   * only if that commits. Without it, `queueAfterCommit` calls `perform` once the transaction has committed.
   */
  performInTransaction?: (dispatch: JobDispatch, transaction: JobTransaction) => Promise<void>;
};

/** A Drizzle transaction, as far as queuing in one is concerned */
export type JobTransaction = {
  rollback(): never;
  // Postgres's alone, which a queue in the database sends through. A method, so that Drizzle's narrower parameter is
  // accepted. What it resolves to depends on the driver.
  execute?(query: unknown): Promise<any>;
};

/** What `queueAfterCommit` queues a job with */
export type Enqueue<TContext> = <TPayload>(job: Job<TPayload, TContext>, payload: TPayload) => Promise<void>;

/** One call to `perform()`, as a producer sees it. */
export type JobDispatch = JobMessage & {
  delaySeconds: number | undefined;
  /** Runs the job's handler here and now, building its context first. */
  run: () => Promise<void>;
  /** For a failure after `perform()` has returned, which the caller can no longer be told about. */
  reportError: (error: unknown) => void;
};

/**
 * A queue backend: the producer and the consumer of one kind of queue, which only work together. `sqsBackend()` from
 * `@ballast-js/jobs/sqs` is one.
 *
 * `TConsumer` is whatever runs the jobs. A consumer that's given its messages is the function its platform calls with
 * them, as a Lambda's handler is. One that fetches them, in a long-running process, is a `JobWorker`.
 */
export type JobBackend<TConsumer> = {
  /** Puts jobs where the consumer will find them, holding each one back for its `delaySeconds`. */
  producer: JobProducer;
  createConsumer: JobConsumer<TConsumer>;
};

/**
 * Makes the consumer of a queue's jobs. Every job module has to be imported before this is called.
 *
 * A consumer is responsible for:
 *
 * - **Checking the job names** before it takes any message: call `queue.assertUniqueNames()` here, so that a mistake
 *   stops startup.
 * - **Running messages** through `queue.startBatch()`, called once for each batch it receives or fetches. That builds
 *   the context, finds the job and reports failures.
 * - **Retrying a failed message alone.** The other messages of its batch have succeeded and mustn't run again.
 * - **Giving up eventually.** A message that keeps failing has to be set aside after a limited number of attempts, where
 *   someone can inspect and resend it (a dead-letter queue). It mustn't be retried forever, or silently dropped.
 *
 * A message is only removed from the queue once its job has succeeded, or once it's been set aside, so a consumer that
 * dies partway through leaves it to be run again.
 */
export type JobConsumer<TConsumer> = <TContext>(
  queue: JobQueue<TContext>,
) => TConsumer;

/** A consumer that fetches its own messages. */
export type JobWorker = {
  /**
   * Starts fetching, and resolves once it has: it doesn't wait for the worker to stop. A later failure to fetch is for
   * the worker to report and retry.
   */
  start: () => Promise<void>;
  /**
   * Stops fetching, and resolves once the jobs already running have finished, so that the process can exit. Messages
   * not yet run stay on the queue. Safe to call when the worker isn't running.
   */
  stop: () => Promise<void>;
};

export type RunOptions = {
  /**
   * The job has failed if it hasn't finished within this. It can't be stopped, so it carries on. For a consumer whose
   * host doesn't stop it, as Lambda does.
   */
  timeoutMs?: number;
};

/** What travels through a queue. */
export type JobMessage = { jobName: string; payload: unknown };

export type JobErrorInfo = {
  /** Unknown when a message couldn't be read. */
  jobName: string | undefined;
  /** Where it failed: after `perform()` returned, or in a queue's consumer. */
  source: "perform" | "consumer";
};

export type JobQueueOptions<TContext> = {
  /**
   * Read on every `perform()`, so tests can swap it. Leave it out, or return `undefined`, for the default: the queue
   * that the `sqsJobs()` plugin deployed, or away from a deploy, `testProducer()` when `NODE_ENV` is `test` and
   * `asyncProducer()` otherwise.
   */
  producer?: () => JobProducer | undefined;
  /**
   * Builds what handlers depend on (database, mail, API clients). Called once per consumer batch, and once per job
   * a producer runs in-process. Memoize inside it if building is expensive.
   */
  context: () => TContext | Promise<TContext>;
  /**
   * A job failed where no caller can be told. Defaults to `console.error`; report to your error tracker here. A
   * consumer still fails the message, whatever this does.
   */
  onError?: (error: unknown, info: JobErrorInfo) => void;
};

export type JobDefinition<TPayload, TContext> = {
  /** Unique across the queue's jobs: it's how a queued message finds its job. */
  name: string;
  handler: (payload: TPayload, ctx: TContext) => Promise<void>;
  /** How long a queue should hold the job back. Producers that run jobs in-process don't wait. */
  delaySeconds?: number;
};

export type Job<TPayload, TContext> = {
  name: string;
  /** The job's logic, so tests can call it directly with their own context. */
  handler: (payload: TPayload, ctx: TContext) => Promise<void>;
  /** The call site everywhere in the app: does whatever the producer does. */
  perform: (payload: TPayload) => Promise<void>;
};

export type JobQueue<TContext> = {
  /**
   * Defines a job. A queue delivers at least once, so a handler has to tolerate running twice, and should read the
   * state it needs from the database rather than trust the payload to still be current. Payloads travel as JSON.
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
   * For a queue's consumer: call once per batch of messages, and pass each message to the function returned. It
   * builds one context for the batch, runs the job, and reports and rethrows any failure, including `read`'s.
   */
  startBatch: () => (read: () => JobMessage, options?: RunOptions) => Promise<void>;
  /**
   * Runs `fn` in a transaction on `db`, queuing what it passes to `enqueue` only if that commits. A queue in the same
   * database (pg-boss) queues the jobs as part of the transaction. Any other is sent them right after the commit, so a
   * process that dies in between loses them, and a failure to send rejects although the writes are saved.
   *
   * `db` is a Drizzle database, not a transaction. Resolves to what `fn` returns.
   *
   * ```ts
   * await jobs.queueAfterCommit(db, async (tx, enqueue) => {
   *   const [user] = await tx.insert(users).values(data).returning();
   *   await enqueue(welcomeJob, { userId: user.id });
   * });
   * ```
   */
  queueAfterCommit: <TTx extends JobTransaction, TResult>(
    db: { transaction: <R>(callback: (tx: TTx) => Promise<R>) => Promise<R> },
    fn: (tx: TTx, enqueue: Enqueue<TContext>) => Promise<TResult>,
  ) => Promise<TResult>;
  /** For a consumer to call at startup, after every job module is imported: throws if two jobs share a name. */
  assertUniqueNames: () => void;
};

/** Rejects if `job` hasn't settled within `ms` */
async function within(ms: number, job: Promise<void>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`The job didn't finish within ${ms / 1000} seconds`)), ms);
  });
  try {
    await Promise.race([job, expired]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * A set of background jobs. Call it once per app:
 *
 * ```ts
 * export const jobs = createJobQueue({ context });
 * export const { defineJob } = jobs;
 * ```
 */
export function createJobQueue<TContext>(
  options: JobQueueOptions<TContext>,
): JobQueue<TContext> {
  type Registered = (payload: unknown, ctx: TContext) => Promise<void>;
  const registry = new Map<string, Registered>();
  const duplicates = new Set<string>();
  /** How each of this queue's jobs is sent */
  const dispatches = new WeakMap<object, (payload: unknown) => JobDispatch>();
  const currentProducer = () => options.producer?.() ?? defaultProducer();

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
    // A duplicate is reported by assertUniqueNames() rather than thrown here: a dev server's hot reload re-runs a
    // job module against the same queue, which is not a mistake.
    if (registry.has(name)) duplicates.add(name);
    // The one place the payload type is erased: a message is only matched to a job by name at run time.
    registry.set(name, (payload, ctx) => handler(payload as TPayload, ctx));

    const dispatch = (payload: TPayload): JobDispatch => ({
      jobName: name,
      payload,
      delaySeconds,
      // The context is built in here, so a failure to build it is the job's failure, not the caller's.
      run: async () => handler(payload, await options.context()),
      reportError: (error) => report(error, { jobName: name, source: "perform" }),
    });

    async function perform(payload: TPayload) {
      await currentProducer().perform(dispatch(payload));
    }

    const job = { name, handler, perform };
    dispatches.set(job, dispatch as (payload: unknown) => JobDispatch);
    return job;
  }

  async function queueAfterCommit<TTx extends JobTransaction, TResult>(
    db: { transaction: <R>(callback: (tx: TTx) => Promise<R>) => Promise<R> },
    fn: (tx: TTx, enqueue: Enqueue<TContext>) => Promise<TResult>,
  ): Promise<TResult> {
    // Nested, "after the commit" would be before the outer transaction's
    if ("rollback" in db) throw new Error("queueAfterCommit() takes the database, not a transaction");
    const waiting: (() => Promise<void>)[] = [];

    const result = await db.transaction(async (tx) => {
      let open = true;
      const enqueue: Enqueue<TContext> = async (job, payload) => {
        if (!open) throw new Error(`"${job.name}" was enqueued after its transaction had finished`);
        const dispatch = dispatches.get(job);
        if (!dispatch) throw new Error(`"${job.name}" isn't a job of this queue`);
        const producer = currentProducer();
        if (producer.performInTransaction) await producer.performInTransaction(dispatch(payload), tx);
        // Through the job, so that it's whatever performs jobs by then
        else waiting.push(() => job.perform(payload));
      };
      try {
        return await fn(tx, enqueue);
      } finally {
        open = false;
      }
    });

    // One that can't be sent doesn't keep the others back
    const failures: unknown[] = [];
    for (const send of waiting) await send().catch((error: unknown) => failures.push(error));
    if (failures.length > 0) {
      throw new AggregateError(failures, `The transaction committed, but ${failures.length} job(s) couldn't be queued`);
    }
    return result;
  }

  function startBatch() {
    let built: Promise<TContext> | undefined;
    const context = () =>
      (built ??= Promise.resolve().then(() => options.context()));

    return async (read: () => JobMessage, { timeoutMs }: RunOptions = {}) => {
      let jobName: string | undefined;
      try {
        const message = read();
        jobName = message.jobName;
        const run = async (name: string) => dispatchJob(name, message.payload, await context());
        await (timeoutMs === undefined ? run(jobName) : within(timeoutMs, run(jobName)));
      } catch (error) {
        report(error, { jobName, source: "consumer" });
        throw error;
      }
    };
  }

  function assertUniqueNames() {
    if (duplicates.size > 0) {
      throw new Error(
        `More than one job is named ${[...duplicates].map((n) => `"${n}"`).join(", ")}`,
      );
    }
  }

  return { defineJob, dispatchJob, startBatch, queueAfterCommit, assertUniqueNames };
}

export { processTracked, type WorkTracker } from "./tracking.js";
