export { asyncAdapter, testAdapter } from "./adapters.js";

/**
 * How `perform()` runs a job: the queue backend. An app picks one per environment, as with Rails'
 * `config.active_job.queue_adapter`. `asyncAdapter()` and `testAdapter()` are here; `sqsAdapter()` is in
 * `@ballast-js/jobs/sqs`. Implement this to add another.
 */
export type JobAdapter = {
  /**
   * Arrange for the job to run. Must not make the caller wait for the job itself. Reject if the job couldn't be
   * handed off; report failures that happen afterwards with `dispatch.reportError`.
   */
  perform: (dispatch: JobDispatch) => Promise<void>;
};

/** One call to `perform()`, as an adapter sees it. */
export type JobDispatch = JobMessage & {
  delaySeconds: number | undefined;
  /** Runs the job's handler here and now, building its context first. */
  run: () => Promise<void>;
  /** For a failure after `perform()` has returned, which the caller can no longer be told about. */
  reportError: (error: unknown) => void;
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
  /** Read on every `perform()`, so tests can swap it. */
  adapter: () => JobAdapter | undefined;
  /**
   * Builds what handlers depend on (database, mail, API clients). Called once per consumer batch, and once per job
   * an adapter runs in-process. Memoize inside it if building is expensive.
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
  /** How long a queue should hold the job back. Adapters that run jobs in-process don't wait. */
  delaySeconds?: number;
};

export type Job<TPayload, TContext> = {
  name: string;
  /** The job's logic, so tests can call it directly with their own context. */
  handler: (payload: TPayload, ctx: TContext) => Promise<void>;
  /** The call site everywhere in the app: does whatever the adapter does. */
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
  startBatch: () => (read: () => JobMessage) => Promise<void>;
  /** For a consumer to call at startup, after every job module is imported: throws if two jobs share a name. */
  assertUniqueNames: () => void;
};

/**
 * A set of background jobs. Call it once per app:
 *
 * ```ts
 * export const jobs = createJobQueue({ adapter: () => adapter, context });
 * export const { defineJob } = jobs;
 * ```
 */
export function createJobQueue<TContext>(
  options: JobQueueOptions<TContext>,
): JobQueue<TContext> {
  type Registered = (payload: unknown, ctx: TContext) => Promise<void>;
  const registry = new Map<string, Registered>();
  const duplicates = new Set<string>();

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

    async function perform(payload: TPayload) {
      const adapter = options.adapter();
      if (!adapter) {
        throw new Error(`No job adapter is configured; can't perform "${name}"`);
      }
      await adapter.perform({
        jobName: name,
        payload,
        delaySeconds,
        // The context is built in here, so a failure to build it is the job's failure, not the caller's.
        run: async () => handler(payload, await options.context()),
        reportError: (error) =>
          report(error, { jobName: name, source: "perform" }),
      });
    }

    return { name, handler, perform };
  }

  function startBatch() {
    let built: Promise<TContext> | undefined;
    const context = () =>
      (built ??= Promise.resolve().then(() => options.context()));

    return async (read: () => JobMessage) => {
      let jobName: string | undefined;
      try {
        const message = read();
        jobName = message.jobName;
        await dispatchJob(jobName, message.payload, await context());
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

  return { defineJob, dispatchJob, startBatch, assertUniqueNames };
}

export { processTracked, type WorkTracker } from "./tracking.js";
