/** Data that moves along with a schema change, run by either database's migrator */
import type { ErrorReporter } from "@ballast-js/core/errors";

/** What one backfill reports. A problem with a single record belongs in `problems`; throwing is for the whole backfill failing. */
export type BackfillReport = {
  /** One line per record the backfill couldn't do. */
  problems: string[];
};

/**
 * Data that has to move along with a schema change and can't be done in plain SQL, such as giving files from before a
 * feature an attachment. It runs on every deploy, so it has to be idempotent: a run with nothing left to do should cost
 * a query or two. Delete it, along with whatever it reads, once every environment has been through it.
 */
export type Backfill = () => Promise<BackfillReport>;

/** Run in order, after the SQL migrations. */
export type Backfills = ReadonlyArray<readonly [name: string, run: Backfill]>;

export type BackfillResults = Record<
  string,
  BackfillReport | { error: string }
>;

export type BackfillHooks = {
  /** A backfill finished but couldn't do some records. Defaults to `console.warn`. Report it to your error tracker here. */
  onProblems?: (name: string, problems: string[]) => void;
  /** A backfill threw. Defaults to `console.error`. Report it to your error tracker here. */
  onError?: (name: string, error: unknown) => void;
};

/**
 * Runs each backfill in order. Neither a problem with one record nor a whole backfill failing stops the rest or fails
 * the deploy: it goes to the hooks, and the results say what happened.
 */
export async function runBackfills(
  backfills: Backfills,
  hooks: BackfillHooks = {},
): Promise<BackfillResults> {
  const {
    onProblems = (name, problems) =>
      console.warn(`Backfill ${name}: ${problems.length} problem(s)`, problems),
    onError = (name, error) =>
      console.error(`Backfill ${name} failed:`, error),
  } = hooks;

  const results: BackfillResults = {};
  for (const [name, run] of backfills) {
    try {
      const report = await run();
      results[name] = report;
      if (report.problems.length > 0) onProblems(name, report.problems);
    } catch (error) {
      onError(name, error);
      results[name] = {
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
  return results;
}

/** Where a deploy's backfill problems go: the logs, and the error tracker when there is one */
export function backfillHooks(errors: ErrorReporter | undefined): BackfillHooks {
  if (!errors) return {};
  const tags = (backfill: string) => ({ area: "backfill", backfill });
  return {
    onProblems: (name, problems) => {
      console.warn(`Backfill ${name}: ${problems.length} problem(s)`, problems);
      errors.message(`Backfill ${name}: ${problems.length} problem(s)`, {
        level: "warning",
        tags: tags(name),
        extra: { problems },
      });
    },
    onError: (name, error) => {
      console.error(`Backfill ${name} failed:`, error);
      errors.report(error, { tags: tags(name) });
    },
  };
}
