/** Ported from Songwriters in Seattle, where this code began */
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createPgWorkClaims } from "../src/pg/claims.js";
import { db, emptyDb, pool } from "./db.js";
import { workClaims } from "./schema.js";

const { claimWork, completeWork, findStuckWork, processClaimed, pruneAndReportWork, pruneCompletedWork, releaseWork } =
  createPgWorkClaims({
  db,
  table: workClaims,
});

beforeEach(emptyDb);
afterAll(() => pool.end());

const SCOPE = "expire-classified-ads";
const T0 = new Date("2026-06-01T12:00:00Z");
const MIN = 60_000;
const at = (minutes: number) => new Date(T0.getTime() + minutes * MIN);
const rowOf = async (key: string) =>
  (await db.select().from(workClaims).where(eq(workClaims.key, key)))[0];

describe("claimWork", () => {
  it("claims what's free, once, and tells a second claimer it lost", async () => {
    const opts = { now: T0, leaseMs: 30 * MIN };

    expect(await claimWork(SCOPE, ["a", "b"], opts, db)).toEqual(["a", "b"]);
    expect(await claimWork(SCOPE, ["a", "b", "c"], opts, db)).toEqual(["c"]);
    expect(await claimWork(SCOPE, [], opts, db)).toEqual([]);
  });

  it("claims a key listed twice once", async () => {
    expect(
      await claimWork(SCOPE, ["a", "a"], { now: T0, leaseMs: MIN }, db),
    ).toEqual(["a"]);
  });

  it("keeps sweeps' keys apart", async () => {
    await claimWork(SCOPE, ["a"], { now: T0, leaseMs: MIN }, db);
    expect(
      await claimWork(
        "expire-checkout-holds",
        ["a"],
        { now: T0, leaseMs: MIN },
        db,
      ),
    ).toEqual(["a"]);
  });

  it("lets a later run take over a claim once its lease has run out, and counts the attempt", async () => {
    await claimWork(SCOPE, ["a"], { now: T0, leaseMs: 30 * MIN }, db);

    expect(
      await claimWork(SCOPE, ["a"], { now: at(29), leaseMs: 30 * MIN }, db),
    ).toEqual([]);
    expect(
      await claimWork(SCOPE, ["a"], { now: at(30), leaseMs: 30 * MIN }, db),
    ).toEqual(["a"]);

    const row = await rowOf("a");
    expect(row).toMatchObject({ attempts: 2, completedAt: null });
    expect(row.claimedAt).toEqual(at(30));
    expect(row.leaseUntil).toEqual(at(60));
  });

  it("never takes over a completed claim, however old", async () => {
    await claimWork(SCOPE, ["a"], { now: T0, leaseMs: MIN }, db);
    await completeWork(SCOPE, "a", T0, db);

    expect(
      await claimWork(SCOPE, ["a"], { now: at(10_000), leaseMs: MIN }, db),
    ).toEqual([]);
  });

  it("never takes over a claim with no lease, until it's released", async () => {
    await claimWork(SCOPE, ["a"], { now: T0, leaseMs: null }, db);

    expect(
      await claimWork(SCOPE, ["a"], { now: at(10_000), leaseMs: null }, db),
    ).toEqual([]);
    expect((await rowOf("a")).leaseUntil).toBeNull();

    await releaseWork(SCOPE, "a", db);
    expect(
      await claimWork(SCOPE, ["a"], { now: at(10_001), leaseMs: null }, db),
    ).toEqual(["a"]);
  });
});

describe("completeWork and releaseWork", () => {
  it("complete marks it done; release frees an unfinished claim but leaves a completed one", async () => {
    await claimWork(SCOPE, ["done", "undone"], { now: T0, leaseMs: MIN }, db);
    await completeWork(SCOPE, "done", at(1), db);

    await releaseWork(SCOPE, "done", db);
    await releaseWork(SCOPE, "undone", db);

    expect((await rowOf("done")).completedAt).toEqual(at(1));
    expect(await rowOf("undone")).toBeUndefined();
  });
});

describe("processClaimed", () => {
  const run = (
    items: string[],
    act: (item: string) => Promise<void>,
    now = T0,
  ) =>
    processClaimed({
      scope: SCOPE,
      items,
      keyOf: (item) => `k:${item}`,
      act,
      now,
      leaseMs: 30 * MIN,
      failureMessage: (count) => `${count} failed`,
    });

  it("acts on each claimed item once and completes it, and repeats nothing", async () => {
    const act = vi.fn<(item: string) => Promise<void>>().mockResolvedValue();

    expect(await run(["a", "b"], act)).toBe(2);
    expect(act.mock.calls.map(([item]) => item)).toEqual(["a", "b"]);
    expect((await rowOf("k:a")).completedAt).toEqual(T0);

    act.mockClear();
    expect(await run(["a", "b", "c"], act, at(5))).toBe(1);
    expect(act.mock.calls.map(([item]) => item)).toEqual(["c"]);
  });

  it("acts on an item listed twice once", async () => {
    const act = vi.fn<(item: string) => Promise<void>>().mockResolvedValue();
    expect(await run(["a", "a"], act)).toBe(1);
    expect(act).toHaveBeenCalledTimes(1);
  });

  it("releases an item that failed, tries the rest, then reports every failure", async () => {
    const act = vi
      .fn<(item: string) => Promise<void>>()
      .mockImplementation(async (item) => {
        if (item !== "ok") throw new Error(`${item} broke`);
      });

    const error = await run(["bad1", "ok", "bad2"], act).catch((e) => e);

    expect(error).toBeInstanceOf(AggregateError);
    expect(error.message).toBe("2 failed");
    expect(error.errors.map((e: Error) => e.message)).toEqual([
      "bad1 broke",
      "bad2 broke",
    ]);
    // The one that worked is done; the failures were released, so they're retried.
    expect((await rowOf("k:ok")).completedAt).toEqual(T0);
    expect(await rowOf("k:bad1")).toBeUndefined();
    act.mockReset().mockResolvedValue();
    expect(await run(["bad1", "ok", "bad2"], act, at(1))).toBe(2);
    expect(act.mock.calls.map(([item]) => item)).toEqual(["bad1", "bad2"]);
  });

  describe("with keepWhenDone: false (a lock, not a record)", () => {
    const lock = (act: (item: string) => Promise<void>, now = T0) =>
      processClaimed({
        scope: SCOPE,
        items: ["a"],
        keyOf: (item) => `k:${item}`,
        act,
        now,
        leaseMs: 30 * MIN,
        keepWhenDone: false,
      });

    it("keeps an overlapping run out while one is acting, then lets the next in", async () => {
      let overlapping = -1;
      const act = vi
        .fn<(item: string) => Promise<void>>()
        .mockImplementation(async () => {
          // Another run starts while this one holds the claim.
          overlapping = await lock(vi.fn().mockResolvedValue(undefined));
        });

      expect(await lock(act)).toBe(1);
      expect(overlapping).toBe(0);
      expect(act).toHaveBeenCalledTimes(1);

      // Nothing is remembered: a later run acts again.
      const later = vi
        .fn<(item: string) => Promise<void>>()
        .mockResolvedValue();
      expect(await lock(later, at(1))).toBe(1);
      expect(await rowOf("k:a")).toBeUndefined();
    });

    it("lets go of the claim when the act fails, so a retry can run", async () => {
      await expect(
        lock(vi.fn().mockRejectedValue(new Error("boom"))),
      ).rejects.toBeInstanceOf(AggregateError);
      expect(await rowOf("k:a")).toBeUndefined();
      expect(await lock(vi.fn().mockResolvedValue(undefined), at(1))).toBe(1);
    });
  });

  it("does nothing for no items", async () => {
    const act = vi.fn<(item: string) => Promise<void>>();
    expect(await run([], act)).toBe(0);
    expect(act).not.toHaveBeenCalled();
  });
});

describe("pruneCompletedWork", () => {
  it("deletes completed claims older than the cutoff, and nothing else", async () => {
    const claim = (
      key: string,
      completedAt: Date | null,
      leaseUntil: Date | null = null,
    ) =>
      db.insert(workClaims).values({
        scope: SCOPE,
        key,
        claimedAt: at(-1000),
        completedAt,
        leaseUntil,
      });
    await claim("old-done", at(-200));
    await claim("recent-done", at(-10));
    await claim("old-held", null);
    await claim("old-leased", null, at(-100));

    expect(await pruneCompletedWork(at(-100), db)).toBe(1);

    const left = (await db.select().from(workClaims)).map((c) => c.key).sort();
    expect(left).toEqual(["old-held", "old-leased", "recent-done"]);
  });

  it("does nothing when there is nothing to prune", async () => {
    expect(await pruneCompletedWork(at(0), db)).toBe(0);
  });
});

describe("findStuckWork", () => {
  it("lists claims retried at least that many times that never completed", async () => {
    const claim = (key: string, attempts: number, completedAt: Date | null) =>
      db
        .insert(workClaims)
        .values({ scope: SCOPE, key, claimedAt: T0, attempts, completedAt });
    await claim("stuck", 5, null);
    await claim("stuck-worse", 9, null);
    await claim("retried-twice", 2, null);
    await claim("retried-then-done", 7, T0);

    expect(await findStuckWork(5, db)).toEqual([
      { scope: SCOPE, key: "stuck", attempts: 5, claimedAt: T0 },
      { scope: SCOPE, key: "stuck-worse", attempts: 9, claimedAt: T0 },
    ]);
  });

  it("sees a claim that keeps dying: each takeover after its lease counts an attempt", async () => {
    for (let run = 0; run < 5; run++) {
      await claimWork(SCOPE, ["dies"], { now: at(run * 60), leaseMs: MIN }, db);
    }
    expect((await findStuckWork(5, db)).map((c) => c.key)).toEqual(["dies"]);
  });
});

describe("pruneAndReportWork", () => {
  const DAY = 24 * 60 * MIN;
  const now = new Date("2026-06-10T12:00:00Z");
  const ago = (ms: number) => new Date(now.getTime() - ms);

  it("keeps a completed claim until its retention has passed", async () => {
    const message = vi.fn<(message: string) => void>();
    await db.insert(workClaims).values([
      { scope: SCOPE, key: "inside", claimedAt: ago(90 * DAY), completedAt: ago(90 * DAY - MIN) },
      { scope: SCOPE, key: "outside", claimedAt: ago(90 * DAY), completedAt: ago(90 * DAY + MIN) },
    ]);

    expect(await pruneAndReportWork(now, { errors: { message } })).toEqual({ prunedCount: 1, stuckCount: 0 });
    expect((await db.select().from(workClaims)).map((c) => c.key)).toEqual(["inside"]);
    expect(message).not.toHaveBeenCalled();
    expect(await pruneAndReportWork(now, { errors: { message }, retentionMs: DAY })).toMatchObject({ prunedCount: 1 });
  });

  it("reports claims that keep being retried, once, and leaves them alone", async () => {
    const message = vi.fn<(message: string, context?: unknown) => void>();
    await db.insert(workClaims).values([
      { scope: SCOPE, key: "dies-a", claimedAt: ago(180 * DAY), attempts: 5 },
      { scope: SCOPE, key: "dies-b", claimedAt: ago(MIN), attempts: 8 },
      { scope: SCOPE, key: "once-retried", claimedAt: ago(MIN), attempts: 2 },
    ]);

    expect(await pruneAndReportWork(now, { errors: { message } })).toEqual({ prunedCount: 0, stuckCount: 2 });
    expect(message).toHaveBeenCalledExactlyOnceWith("2 work claim(s) keep being retried without completing", {
      level: "warning",
      extra: {
        stuck: [expect.objectContaining({ key: "dies-a" }), expect.objectContaining({ key: "dies-b", attempts: 8 })],
      },
    });
    expect(await db.select().from(workClaims)).toHaveLength(3);
  });
});
