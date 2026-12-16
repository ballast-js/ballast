import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool, type PoolConfig } from "pg";
import { PG_UTC_OPTIONS } from "./pg.js";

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

/** How the migrator reaches the database: one of these two, never both. */
export type MigratorConnection =
  | {
      /**
       * Where to migrate, from wherever the app keeps it. The migration's pool gets a UTC session and one connection. A
       * function is read each time the handler runs.
       */
      connectionString: string | (() => string);
      poolConfig?: never;
    }
  | {
      /**
       * Connection settings for the migration's own pool, instead of `connectionString`: to add TLS settings (a pinned
       * CA, say), for example. Keep `PG_UTC_OPTIONS` in it.
       */
      poolConfig: PoolConfig | (() => PoolConfig);
      connectionString?: never;
    };

export type MigratorOptions = BackfillHooks &
  MigratorConnection & {
    /**
     * Where the migration SQL and its `meta/` live, as the function's deployment package sees it. Defaults to
     * `./drizzle`: copy the repo's drizzle folder next to the handler in the deploy config.
     */
    migrationsFolder?: string;
    /** Data backfills to run after the SQL, in order, before the migrator returns (so before the web function goes live). */
    backfills?: Backfills;
  };

export type MigratorResult = { success: true; backfills: BackfillResults };

/**
 * The deployed migrator: a Lambda handler (or any async function) that runs every pending Drizzle migration, then the
 * app's backfills. If the migration fails it throws, so the deploy that invoked it fails and the new code never goes
 * live against an old schema.
 *
 * Backfills run after the migration pool is closed, so they use the app's own database handle. A backfill that fails is
 * reported, not fatal.
 */
export function createMigratorHandler(
  options: MigratorOptions,
): () => Promise<MigratorResult> {
  const { migrationsFolder = "./drizzle", backfills = [], ...rest } = options;

  function resolvePoolConfig(): PoolConfig {
    if (options.poolConfig !== undefined) {
      return typeof options.poolConfig === "function" ? options.poolConfig() : options.poolConfig;
    }
    const connectionString =
      typeof options.connectionString === "function" ? options.connectionString() : options.connectionString;
    // Without this, pg would quietly connect to whatever its PG* variables and defaults point at
    if (!connectionString) {
      throw new Error("The migrator's connectionString is empty");
    }
    return { connectionString, ...PG_UTC_OPTIONS, max: 1 };
  }

  return async function handler() {
    const pool = new Pool(resolvePoolConfig());
    try {
      await migrate(drizzle({ client: pool }), { migrationsFolder });
    } finally {
      await pool.end();
    }
    const results = await runBackfills(backfills, {
      onProblems: rest.onProblems,
      onError: rest.onError,
    });
    console.log("migrator success", JSON.stringify(results));
    return { success: true, backfills: results };
  };
}
