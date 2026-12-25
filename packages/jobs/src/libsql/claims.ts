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
import { retryWhileBusy } from "@ballast-js/core/busy";
import { and, asc, eq, gte, isNotNull, isNull, lt, lte, sql } from "drizzle-orm";
import { integer, sqliteTable, text, unique, type BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import { workClaimsFrom, type StuckClaim } from "../claims.js";

export type { StuckClaim } from "../claims.js";

/**
 * The `work_claims` table, made inside the app's own schema so its migrations include it:
 *
 * ```ts
 * export const workClaims = libsqlWorkClaimsTable();
 * ```
 */
export function libsqlWorkClaimsTable() {
  // Times are stored as milliseconds, so that they sort and keep what a Date holds
  const time = (name: string) => integer(name, { mode: "timestamp_ms" });
  return sqliteTable(
    "work_claims",
    {
      id: integer("id").primaryKey({ autoIncrement: true }),
      scope: text("scope").notNull(),
      key: text("key").notNull(),
      claimedAt: time("claimed_at").notNull(),
      leaseUntil: time("lease_until"),
      completedAt: time("completed_at"),
      // How many times it has been claimed, so a unit that keeps dying shows
      attempts: integer("attempts").notNull().default(1),
    },
    (t) => [unique().on(t.scope, t.key)],
  );
}

export type LibsqlWorkClaimsTable = ReturnType<typeof libsqlWorkClaimsTable>;

/** Any drizzle libSQL database or transaction */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type LibsqlDb = BaseSQLiteDatabase<"async", any, any, any>;

/** Binds the work claim functions to the app's database and its `libsqlWorkClaimsTable()`. Each takes an optional transaction last. */
export function createLibsqlWorkClaims({ db, table: workClaims }: { db: LibsqlDb; table: LibsqlWorkClaimsTable }) {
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
    dbOrTx: LibsqlDb = db,
  ): Promise<string[]> {
    const unique = [...new Set(keys)];
    if (unique.length === 0) return [];
    const leaseUntil = leaseMs === null ? null : new Date(now.getTime() + leaseMs);

    const claimed = await retryWhileBusy(() =>
      dbOrTx
        .insert(workClaims)
        .values(unique.map((key) => ({ scope, key, claimedAt: now, leaseUntil })))
        .onConflictDoUpdate({
          target: [workClaims.scope, workClaims.key],
          set: { claimedAt: now, leaseUntil, attempts: sql`${workClaims.attempts} + 1` },
          setWhere: and(isNull(workClaims.completedAt), isNotNull(workClaims.leaseUntil), lte(workClaims.leaseUntil, now)),
        })
        .returning({ key: workClaims.key }),
    );
    return claimed.map((row) => row.key);
  }

  /** Marks a claimed unit done, for good: it is never claimed again. */
  async function completeWork(scope: string, key: string, now: Date, dbOrTx: LibsqlDb = db): Promise<void> {
    await retryWhileBusy(() =>
      dbOrTx
        .update(workClaims)
        .set({ completedAt: now })
        .where(and(eq(workClaims.scope, scope), eq(workClaims.key, key))),
    );
  }

  /**
   * Gives up a claim whose action failed, so the next run can take the unit straight away instead of waiting out its
   * lease (or, with no lease, ever). A completed unit is left alone.
   */
  async function releaseWork(scope: string, key: string, dbOrTx: LibsqlDb = db): Promise<void> {
    await retryWhileBusy(() => dbOrTx.delete(workClaims).where(and(eq(workClaims.scope, scope), eq(workClaims.key, key), isNull(workClaims.completedAt))));
  }

  /**
   * Deletes the claims completed before `olderThan`, and returns how many. A completed claim is only ever read to stop
   * its unit being claimed again, so once nothing could bring that unit due again it is dead weight: pick `olderThan`
   * well past that (a key that names a term or an event is over when the term or event is). Claims that aren't completed
   * are left alone, whatever their age: they are either held, retryable or waiting on a person.
   */
  async function pruneCompletedWork(olderThan: Date, dbOrTx: LibsqlDb = db): Promise<number> {
    const deleted = await retryWhileBusy(() =>
      dbOrTx
        .delete(workClaims)
        .where(and(isNotNull(workClaims.completedAt), lt(workClaims.completedAt, olderThan)))
        .returning({ id: workClaims.id }),
    );
    return deleted.length;
  }

  /**
   * Claims that have been taken `minAttempts` times or more and never completed: a unit whose runs keep dying (a claim
   * is taken over only when its lease runs out with the work not finished). A unit that fails cleanly is released, which
   * forgets the claim and its attempts, so those don't show here; they are reported when they throw.
   */
  async function findStuckWork(minAttempts: number, dbOrTx: LibsqlDb = db): Promise<StuckClaim[]> {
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

  return workClaimsFrom<LibsqlDb>({ claimWork, completeWork, releaseWork, pruneCompletedWork, findStuckWork });
}
