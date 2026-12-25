/**
 * Progress kept in a `work_claims` row: the tracker for work whose own row has nowhere to say "started", such as a
 * reminder email, which leaves no trace on the ad. See `WorkTracker` in `@ballast-js/jobs` for the lifecycle it plugs
 * into.
 *
 * A unit is identified by (scope, key): the scope names the sweep or job, and the key says what makes it "this time". A
 * classified ad's expiry reminder is keyed by the ad and its expiry, so a renewed ad's next term is a new unit.
 *
 * `leaseMs` picks what a crash costs:
 *
 * - a number: the claim can be taken over by a later run once that long has passed without it completing, so a run that
 *   died is retried ("at least once"). An action that finished but whose completion didn't get recorded is done again,
 *   so it should be safe to repeat, or carry its own idempotency key.
 * - `null`: the claim stays until it completes or is released ("at most once"). A run that dies after claiming loses the
 *   unit, but nothing is repeated.
 */
import type { ErrorReporter } from "@ballast-js/core/errors";
import { and, asc, eq, gte, isNotNull, isNull, lt, lte, sql } from "drizzle-orm";
import { integer, pgTable, text, timestamp, unique, type PgDatabase, type PgQueryResultHKT } from "drizzle-orm/pg-core";
import { processTracked, type WorkTracker } from "../tracking.js";

/**
 * The `work_claims` table, made inside the app's own schema so its migrations include it:
 *
 * ```ts
 * export const workClaims = pgWorkClaimsTable();
 * ```
 */
export function pgWorkClaimsTable() {
  return pgTable(
    "work_claims",
    {
      id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
      scope: text("scope").notNull(),
      key: text("key").notNull(),
      claimedAt: timestamp("claimed_at", { mode: "date" }).notNull(),
      leaseUntil: timestamp("lease_until", { mode: "date" }),
      completedAt: timestamp("completed_at", { mode: "date" }),
      // How many times it has been claimed, so a unit that keeps dying shows
      attempts: integer("attempts").notNull().default(1),
    },
    (t) => [unique().on(t.scope, t.key)],
  );
}

export type PgWorkClaimsTable = ReturnType<typeof pgWorkClaimsTable>;

/** Any drizzle Postgres database or transaction */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type PgDb = PgDatabase<PgQueryResultHKT, any, any>;

export type StuckClaim = {
  scope: string;
  key: string;
  attempts: number;
  claimedAt: Date;
};

/** Binds the work claim functions to the app's database and its `pgWorkClaimsTable()`. Each takes an optional transaction last. */
export function createPgWorkClaims({ db, table: workClaims }: { db: PgDb; table: PgWorkClaimsTable }) {
  /**
   * Claims whichever of `keys` are free (never claimed, or claimed with a lease that has expired and not completed) and
   * returns those. One statement, so two overlapping runs can't both win a key. Losing a key is the expected outcome
   * here (someone already holds it), not a duplicate write to hide, which is why this is an upsert where a conflict
   * would otherwise be left to throw.
   */
  async function claimWork(
    scope: string,
    keys: string[],
    { now, leaseMs }: { now: Date; leaseMs: number | null },
    dbOrTx: PgDb = db,
  ): Promise<string[]> {
    const unique = [...new Set(keys)];
    if (unique.length === 0) return [];
    const leaseUntil = leaseMs === null ? null : new Date(now.getTime() + leaseMs);

    const claimed = await dbOrTx
      .insert(workClaims)
      .values(unique.map((key) => ({ scope, key, claimedAt: now, leaseUntil })))
      .onConflictDoUpdate({
        target: [workClaims.scope, workClaims.key],
        set: { claimedAt: now, leaseUntil, attempts: sql`${workClaims.attempts} + 1` },
        setWhere: and(isNull(workClaims.completedAt), isNotNull(workClaims.leaseUntil), lte(workClaims.leaseUntil, now)),
      })
      .returning({ key: workClaims.key });
    return claimed.map((row) => row.key);
  }

  /** Marks a claimed unit done, for good: it is never claimed again. */
  async function completeWork(scope: string, key: string, now: Date, dbOrTx: PgDb = db): Promise<void> {
    await dbOrTx
      .update(workClaims)
      .set({ completedAt: now })
      .where(and(eq(workClaims.scope, scope), eq(workClaims.key, key)));
  }

  /**
   * Gives up a claim whose action failed, so the next run can take the unit straight away instead of waiting out its
   * lease (or, with no lease, ever). A completed unit is left alone.
   */
  async function releaseWork(scope: string, key: string, dbOrTx: PgDb = db): Promise<void> {
    await dbOrTx
      .delete(workClaims)
      .where(and(eq(workClaims.scope, scope), eq(workClaims.key, key), isNull(workClaims.completedAt)));
  }

  /**
   * Deletes the claims completed before `olderThan`, and returns how many. A completed claim is only ever read to stop
   * its unit being claimed again, so once nothing could bring that unit due again it is dead weight: pick `olderThan`
   * well past that (a key that names a term or an event is over when the term or event is). Claims that aren't completed
   * are left alone, whatever their age: they are either held, retryable or waiting on a person.
   */
  async function pruneCompletedWork(olderThan: Date, dbOrTx: PgDb = db): Promise<number> {
    const deleted = await dbOrTx
      .delete(workClaims)
      .where(and(isNotNull(workClaims.completedAt), lt(workClaims.completedAt, olderThan)))
      .returning({ id: workClaims.id });
    return deleted.length;
  }

  /**
   * Claims that have been taken `minAttempts` times or more and never completed: a unit whose runs keep dying (a claim
   * is taken over only when its lease runs out with the work not finished). A unit that fails cleanly is released, which
   * forgets the claim and its attempts, so those don't show here; they are reported when they throw.
   */
  async function findStuckWork(minAttempts: number, dbOrTx: PgDb = db): Promise<StuckClaim[]> {
    return dbOrTx
      .select({
        scope: workClaims.scope,
        key: workClaims.key,
        attempts: workClaims.attempts,
        claimedAt: workClaims.claimedAt,
      })
      .from(workClaims)
      .where(and(isNull(workClaims.completedAt), gte(workClaims.attempts, minAttempts)))
      .orderBy(asc(workClaims.scope), asc(workClaims.key));
  }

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

  return {
    claimWork,
    completeWork,
    releaseWork,
    pruneCompletedWork,
    findStuckWork,
    pruneAndReportWork,
    claimsTracker,
    processClaimed,
  };
}
