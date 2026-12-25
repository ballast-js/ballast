/** The work claims that don't depend on the database: what `pg/claims` and `libsql/claims` build on their queries */
import type { ErrorReporter } from "@ballast-js/core/errors";
import { processTracked, type WorkTracker } from "./tracking.js";

export type StuckClaim = {
  scope: string;
  key: string;
  attempts: number;
  claimedAt: Date;
};

/** The statements each database runs for itself. Each takes an optional transaction last. */
export type WorkClaimsQueries<TDb> = {
  claimWork(
    scope: string,
    keys: string[],
    options: { now: Date; leaseMs: number | null },
    dbOrTx?: TDb,
  ): Promise<string[]>;
  completeWork(scope: string, key: string, now: Date, dbOrTx?: TDb): Promise<void>;
  releaseWork(scope: string, key: string, dbOrTx?: TDb): Promise<void>;
  pruneCompletedWork(olderThan: Date, dbOrTx?: TDb): Promise<number>;
  findStuckWork(minAttempts: number, dbOrTx?: TDb): Promise<StuckClaim[]>;
};

export function workClaimsFrom<TDb>(queries: WorkClaimsQueries<TDb>) {
  const { claimWork, completeWork, releaseWork, pruneCompletedWork, findStuckWork } = queries;

  /**
   * A `WorkTracker` whose progress is a `work_claims` row per item, keyed by `keyOf`. Exclusive: an item another run
   * holds (or has finished) isn't returned, so `act` is acted on by one run at a time. Release gives the claim up when
   * `act` throws; completing it is for good.
   *
   * `keepWhenDone: false` makes it a lock instead: finishing gives the claim up too, so nothing is remembered and the
   * unit can be acted on again later. For work whose own result says whether it's done (a resized image either exists or
   * doesn't) and that only needs two runs kept from overlapping.
   */
  function claimsTracker<T>({
    scope,
    items,
    keyOf,
    leaseMs,
    keepWhenDone = true,
  }: {
    scope: string;
    items: T[];
    keyOf: (item: T) => string;
    leaseMs: number | null;
    keepWhenDone?: boolean;
  }): WorkTracker<T> {
    return {
      exclusive: true,
      async claim(now) {
        const won = new Set(await claimWork(scope, items.map(keyOf), { now, leaseMs }));
        // Only the first of an item listed twice, and only those we won
        return items.filter((item) => won.delete(keyOf(item)));
      },
      complete: (item, now) => (keepWhenDone ? completeWork(scope, keyOf(item), now) : releaseWork(scope, keyOf(item))),
      release: (item) => releaseWork(scope, keyOf(item)),
    };
  }

  /**
   * `processTracked` with a `claimsTracker`: claim each item's key, act on the ones this run won, complete those that
   * worked and release those that threw. Returns how many were acted on and completed.
   */
  async function processClaimed<T>({
    scope,
    items,
    keyOf,
    act,
    now,
    leaseMs,
    keepWhenDone,
    concurrency,
    failureMessage,
  }: {
    scope: string;
    items: T[];
    keyOf: (item: T) => string;
    act: (item: T) => Promise<void>;
    now: Date;
    leaseMs: number | null;
    keepWhenDone?: boolean;
    concurrency?: number;
    failureMessage?: (count: number) => string;
  }): Promise<number> {
    const done = await processTracked({
      tracker: claimsTracker({ scope, items, keyOf, leaseMs, keepWhenDone }),
      act,
      now,
      concurrency,
      failureMessage,
    });
    return done.length;
  }

  /**
   * The daily tidy of the work claims, for a sweep: deletes the completed claims past `retentionMs`, and reports any claim
   * that keeps being retried without finishing (as one message, so a handful of stuck units is one alert).
   *
   * `retentionMs` has to outlast any unit coming due again, since a completed claim is what stops that: give it longer,
   * or use keys that don't recur, for work with a longer memory than the default of 90 days.
   */
  async function pruneAndReportWork(
    now: Date,
    {
      errors,
      retentionMs = 90 * 24 * 60 * 60 * 1000,
      stuckAttempts = 5,
    }: {
      errors: Pick<ErrorReporter, "message">;
      retentionMs?: number;
      /** The first run is attempt 1, so the default reports on the fourth retry */
      stuckAttempts?: number;
    },
  ): Promise<{ prunedCount: number; stuckCount: number }> {
    const prunedCount = await pruneCompletedWork(new Date(now.getTime() - retentionMs));
    const stuck = await findStuckWork(stuckAttempts);
    if (stuck.length > 0) {
      errors.message(`${stuck.length} work claim(s) keep being retried without completing`, {
        level: "warning",
        extra: { stuck },
      });
    }
    return { prunedCount, stuckCount: stuck.length };
  }

  return { ...queries, pruneAndReportWork, claimsTracker, processClaimed };
}
