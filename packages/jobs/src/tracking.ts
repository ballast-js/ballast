/**
 * The lifecycle every piece of work with a side effect should follow, whether a sweep, a job or a webhook-driven path
 * runs it: **recover** what an earlier run started and never finished, **claim** units of work, **act** on each, and
 * **finish** it. A run can happen twice, overlap another, or die halfway, and this is what keeps a unit from being lost
 * or done carelessly twice.
 *
 * What varies from one kind of work to another is where its progress is recorded, and so how a unit is claimed and how
 * unfinished work is found again. A `WorkTracker` is that part, injected into `processTracked`:
 *
 * - `claimsTracker` (from `@ballast-js/jobs/pg/claims`): progress lives in a `work_claims` row, for a unit whose own row has
 *   nowhere to say "started" (a reminder email leaves no trace on the ad). Exclusive; a lease says how long before a run
 *   that died is retried.
 * - A tracker of your own, when the unit's row already says how far it got (a registration's status), so there is
 *   nothing separate to complete or release.
 *
 * Choosing between them is mostly a question about the effect. If it can be made idempotent (a charge with an
 * idempotency key, a guarded cancel), a second attempt is harmless, so progress can live on the row, no lease is needed,
 * and `exclusive` is false. If it can't (an email), the unit needs a claim, and a lease decides whether a crash costs a
 * lost unit or a repeated one.
 */
export type WorkTracker<T> = {
  /**
   * Whether an overlapping run can never act on a unit another run is acting on. When false, `act` must be safe to
   * repeat, and each tracker says so by declaring it: nothing about the lifecycle makes it true for free.
   */
  readonly exclusive: boolean;
  /** Units an earlier run started and never finished, to finish first. */
  unfinished?(now: Date): Promise<T[]>;
  /**
   * Marks units as started, atomically, and returns the ones this run now owns. Called once per run, so a tracker whose
   * claims change what is claimable (capacity) must claim everything that fits in one call.
   */
  claim(now: Date): Promise<T[]>;
  /** Records a unit as done for good. Absent when `act`'s own write does it. */
  complete?(unit: T, now: Date): Promise<void>;
  /**
   * Gives up a unit whose `act` threw, so it's retried at once. Absent when the unit stays recoverable as it is
   * (`unfinished` finds it again).
   */
  release?(unit: T, now: Date): Promise<void>;
};

/**
 * Runs the lifecycle: finishes what's unfinished, claims, then acts on every unit, completing each that worked and
 * releasing each that threw. A failure doesn't stop the rest; they come back together, after every unit was tried, as an
 * `AggregateError`. Returns what `act` returned for each unit that worked.
 */
export async function processTracked<T, R>({
  tracker,
  act,
  now,
  concurrency = 1,
  failureMessage = (count) => `${count} unit(s) of work failed`,
}: {
  tracker: WorkTracker<T>;
  act: (unit: T) => Promise<R>;
  now: Date;
  /**
   * How many units to act on at once. One by one is the default; raise it for a large fan-out of slow, independent calls
   * (enqueueing a message per member), so it fits in the run's time limit.
   */
  concurrency?: number;
  failureMessage?: (count: number) => string;
}): Promise<R[]> {
  const units = [...((await tracker.unfinished?.(now)) ?? []), ...(await tracker.claim(now))];

  const results: R[] = [];
  const failures: unknown[] = [];
  const handle = async (unit: T) => {
    try {
      const result = await act(unit);
      await tracker.complete?.(unit, now);
      return { result };
    } catch (error) {
      failures.push(error);
      try {
        await tracker.release?.(unit, now);
      } catch (releaseError) {
        failures.push(releaseError);
      }
      return null;
    }
  };
  const batch = Math.max(1, concurrency);
  for (let i = 0; i < units.length; i += batch) {
    const outcomes = await Promise.all(units.slice(i, i + batch).map(handle));
    for (const outcome of outcomes) if (outcome) results.push(outcome.result);
  }
  if (failures.length > 0) throw new AggregateError(failures, failureMessage(failures.length));
  return results;
}
