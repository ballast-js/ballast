/** Helpers for testing jobs and work trackers with Vitest */
import { describe, expect, it, vi } from "vitest";
import { provideProducer, providedProducer } from "./defaultProducer.js";
import { processTracked, type Job, type JobMessage, type JobProducer, type WorkTracker } from "./index.js";

/**
 * What every WorkTracker has to satisfy, run against each one by `describeWorkTrackerContract`. The lifecycle
 * (`processTracked`) is the same for all of them; these are the guarantees a tracker has to add, so a new one is tested
 * the same way as the others, and a change to the lifecycle is tested against all of them.
 */
export type TrackerHarness<T> = {
  /** Whether the tracker declares itself exclusive (see WorkTracker). */
  exclusive: boolean;
  /** Creates `count` units of work that are due, and nothing else. */
  seed(count: number): Promise<void>;
  /** A fresh tracker over whatever was seeded. */
  tracker(): WorkTracker<T>;
  /** A stable identity for a unit, to compare which were acted on. */
  idOf(unit: T): string;
  /**
   * Persists what a real `act` would write for a unit, if that's how the
   * tracker knows it's finished (a payment row, say). Often nothing: most
   * trackers record completion themselves.
   */
  finish(unit: T): Promise<void>;
  now: Date;
};

export function describeWorkTrackerContract<T>(
  name: string,
  harness: TrackerHarness<T>,
) {
  const run = (act: (unit: T) => Promise<void>) =>
    processTracked({ tracker: harness.tracker(), act, now: harness.now });

  /** Runs once and returns the ids acted on. */
  const actedOn = async (fail: (id: string) => boolean = () => false) => {
    const ids: string[] = [];
    await run(async (unit) => {
      const id = harness.idOf(unit);
      ids.push(id);
      if (fail(id)) throw new Error(`${id} failed`);
      await harness.finish(unit);
    });
    return ids;
  };

  describe(`WorkTracker contract: ${name}`, () => {
    it("declares whether it is exclusive", async () => {
      await harness.seed(0);
      expect(harness.tracker().exclusive).toBe(harness.exclusive);
    });

    it("does nothing when nothing is due", async () => {
      await harness.seed(0);
      expect(await actedOn()).toEqual([]);
    });

    it("acts on each due unit once, and not again once they're finished", async () => {
      await harness.seed(3);

      const first = await actedOn();
      expect(new Set(first).size).toBe(3);
      expect(first).toHaveLength(3);

      expect(await actedOn()).toEqual([]);
    });

    it("tries every unit when one fails, reports it, and finishes it on a later run", async () => {
      await harness.seed(3);
      const attempted: string[] = [];
      let failed = "";

      const error = await run(async (unit) => {
        const id = harness.idOf(unit);
        attempted.push(id);
        failed ||= id;
        if (id === failed) throw new Error("boom");
        await harness.finish(unit);
      }).catch((e) => e);

      expect(error).toBeInstanceOf(AggregateError);
      expect(attempted).toHaveLength(3);
      // The failed one is picked up again; the others aren't.
      expect(await actedOn()).toEqual([failed]);
    });

    it("treats an overlapping run as it declares: an exclusive tracker never hands a run a unit another is acting on, any other does, so its act has to be safe to repeat", async () => {
      await harness.seed(2);
      let releaseFirst!: () => void;
      const gate = new Promise<void>((resolve) => (releaseFirst = resolve));
      let firstStarted!: () => void;
      const started = new Promise<void>((resolve) => (firstStarted = resolve));
      const firstRunActed: string[] = [];

      const first = run(async (unit) => {
        firstRunActed.push(harness.idOf(unit));
        firstStarted();
        await gate;
        await harness.finish(unit);
      });
      await started;

      // The second run starts while the first is still mid-act.
      const overlapping = await actedOn();

      releaseFirst();
      await first;

      const sharedAUnit = overlapping.some((id) => firstRunActed.includes(id));
      expect(sharedAUnit).toBe(!harness.exclusive);
    });
  });
}

/**
 * Makes `job.perform()` run the job's handler immediately and wait for it, as the async producer does but awaitable: for
 * testing code that queues a job, and asserting on what the job then did. Returns the spy.
 */
export function runJobInline<TPayload, TContext>(job: Job<TPayload, TContext>, context: () => TContext | Promise<TContext>) {
  return vi.spyOn(job, "perform").mockImplementation(async (payload) => job.handler(payload, await context()));
}

/**
 * Runs `fn` with `producer` taking what every queue performs, to assert on what was queued, or to run it (as
 * `asyncProducer()` does) rather than do nothing, as tests otherwise do. A queue made with a `producer` of its own keeps
 * using that.
 *
 * ```ts
 * const perform = vi.fn<JobProducer["perform"]>(async () => {});
 * await withJobProducer({ perform }, () => signUp(email));
 * expect(perform).toHaveBeenCalledWith(expect.objectContaining({ jobName: "sendWelcome" }));
 * ```
 */
export async function withJobProducer<T>(producer: JobProducer, fn: () => T | Promise<T>): Promise<T> {
  const previous = providedProducer();
  provideProducer(producer);
  try {
    return await fn();
  } finally {
    provideProducer(previous);
  }
}

export type TestQueue = {
  /** What has been queued since the last `reset()`, oldest first, as it would have travelled through a queue: as JSON. */
  readonly queued: readonly JobMessage[];
  /** Makes the next job queued reject with `error` instead of being recorded, as when the queue is down. */
  failNext(error?: Error): void;
  /** Forgets what was queued and any pending failure, and takes over from any producer provided since. */
  reset(): void;
};

/**
 * A queue for a whole test file that records what was queued rather than run it. Every queue made without a `producer`
 * of its own sends to it, from when `testQueue()` is called. Make one in a Vitest setup file, or at the top of a test
 * file, and reset it before each test:
 *
 * ```ts
 * const queue = testQueue();
 * beforeEach(queue.reset);
 *
 * await signUp(email);
 * expect(queue.queued).toEqual([{ jobName: "sendWelcome", payload: { email } }]);
 * ```
 */
export function testQueue(): TestQueue {
  const queued: JobMessage[] = [];
  let failure: Error | undefined;

  const producer: JobProducer = {
    async perform({ jobName, payload }) {
      if (failure) {
        const error = failure;
        failure = undefined;
        throw error;
      }
      // As a real producer sends it, so a payload that doesn't survive that shows in the test
      queued.push(JSON.parse(JSON.stringify({ jobName, payload })) as JobMessage);
    },
  };

  function reset() {
    queued.length = 0;
    failure = undefined;
    provideProducer(producer);
  }

  reset();
  return {
    queued,
    failNext(error = new Error("The test queue was told to fail")) {
      failure = error;
    },
    reset,
  };
}
