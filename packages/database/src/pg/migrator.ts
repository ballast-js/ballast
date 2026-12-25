import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool, type PoolConfig } from "pg";
import { runBackfills, type BackfillHooks, type BackfillResults, type Backfills } from "../backfills.js";
import { PG_UTC_OPTIONS } from "./options.js";

export { runBackfills } from "../backfills.js";
export type { Backfill, BackfillHooks, BackfillReport, BackfillResults, Backfills } from "../backfills.js";

/** How the migrator reaches the database: one of these two, never both. */
export type PgMigratorConnection =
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

export type PgMigratorOptions = BackfillHooks &
  PgMigratorConnection & {
    /**
     * Where the migration SQL and its `meta/` live, as the function's deployment package sees it. Defaults to
     * `./drizzle`: copy the repo's drizzle folder next to the handler in the deploy config.
     */
    migrationsFolder?: string;
    /** Data backfills to run after the SQL, in order, before the migrator returns (so before the web function goes live). */
    backfills?: Backfills;
  };

export type PgMigratorResult = { success: true; backfills: BackfillResults };

/**
 * The deployed migrator: a Lambda handler (or any async function) that runs every pending Drizzle migration, then the
 * app's backfills. If the migration fails it throws, so the deploy that invoked it fails and the new code never goes
 * live against an old schema.
 *
 * Backfills run after the migration pool is closed, so they use the app's own database handle. A backfill that fails is
 * reported, not fatal.
 */
export function createPgMigratorHandler(
  options: PgMigratorOptions,
): () => Promise<PgMigratorResult> {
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
