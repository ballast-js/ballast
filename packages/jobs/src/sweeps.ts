/**
 * Sweeps: work that runs on a timer rather than in answer to a request, finding whatever has come due and acting on it.
 * A sweep can run twice, overlap itself, die halfway or be skipped, and should still end up right.
 *
 * An app lists its sweeps and their schedules in one file, which `sweepsInfra` (in `@ballast-js/jobs/sst`) turns into a
 * cron and a Lambda each. That file must import nothing but types, because `sst.config.ts` loads it at deploy time:
 *
 * ```ts
 * import type { SweepSchedules } from "@ballast-js/jobs/sweeps";
 *
 * export const SWEEPS = {
 *   "expire-holds": { every: "5 minutes" },
 *   "send-digest": { cron: "0 14 * * 1" }, // Mondays at 14:00 UTC
 * } as const satisfies SweepSchedules;
 * ```
 */

export type SweepSchedules = Record<string, SweepSchedule>;

/**
 * When a sweep runs: at an interval, or at the times of a cron expression. The expression is the usual five fields (minute,
 * hour, day of the month, month, day of the week from 0 for Sunday), in UTC. It can't restrict both kinds of day.
 */
export type SweepSchedule =
  | { every: `${number} ${"minute" | "hour" | "day"}${"" | "s"}`; cron?: never }
  | { cron: string; every?: never };

export type DefineSweepOptions = {
  /**
   * A sweep threw. Defaults to `console.error`. Awaited before the Lambda can freeze, so flush your error tracker here.
   * The sweep still fails, whatever this does.
   */
  onError?: (
    error: unknown,
    info: { sweepName: string },
  ) => void | Promise<void>;
};

/**
 * Makes an app's `defineSweep`, typed to the names in its schedules:
 *
 * ```ts
 * export const defineSweep = createDefineSweep<keyof typeof SWEEPS>({ onError });
 * export const handler = defineSweep("expire-holds", async (now) => ({ expired: await expireHolds(now) }));
 * ```
 *
 * `run` gets the time to treat as "now", so a test can pass any, and returns a small summary of what it did, which is
 * logged as one line of JSON.
 */
export function createDefineSweep<TName extends string>({
  onError = (error, { sweepName }) =>
    console.error(`Sweep "${sweepName}" failed:`, error),
}: DefineSweepOptions = {}) {
  return function defineSweep<TResult extends Record<string, unknown>>(
    name: TName,
    run: (now: Date) => Promise<TResult>,
  ): () => Promise<TResult> {
    return async () => {
      try {
        const result = await run(new Date());
        console.log(JSON.stringify({ sweep: name, ...result }));
        return result;
      } catch (error) {
        try {
          await onError(error, { sweepName: name });
        } catch (reportingError) {
          // A broken reporter must not hide the sweep's own failure.
          console.error("Sweep error reporting failed:", reportingError, error);
        }
        throw error;
      }
    };
  };
}

/**
 * The name of a sweep's cron in the infrastructure, e.g. "expire-holds" becomes "ExpireHolds". Changing how it's derived
 * would replace every deployed sweep.
 */
export function sweepResourceName(name: string): string {
  return name
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("");
}
