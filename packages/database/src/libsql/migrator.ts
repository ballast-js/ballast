/**
 * The deployed migrator for a libSQL database (SQLite, in a file or hosted, as on Turso): `createPgMigratorHandler`'s
 * counterpart. It takes the client's maker rather than importing one, as a Lambda wants `@libsql/client/web`, which has
 * no native code, and a file needs `@libsql/client`.
 */
import type { Client, Config } from "@libsql/client";
// The entry with no native code. It only wraps the client it's given.
import { drizzle } from "drizzle-orm/libsql/web";
import { migrate } from "drizzle-orm/libsql/migrator";
import { runBackfills, type BackfillHooks, type BackfillResults, type Backfills } from "../backfills.js";

export type { Backfill, BackfillHooks, BackfillReport, BackfillResults, Backfills } from "../backfills.js";

export type LibsqlMigratorOptions = BackfillHooks & {
  /** `createClient`, from `@libsql/client` or `@libsql/client/web` */
  createClient: (config: Config) => Client;
  /** Where to migrate, and how to sign in. A function is read each time the handler runs. */
  config: Config | (() => Config);
  /** Where the migration SQL and its `meta/` live, as the function sees it. Defaults to `./drizzle`. */
  migrationsFolder?: string;
  /** Data backfills to run after the SQL, in order, before the migrator returns */
  backfills?: Backfills;
};

export type LibsqlMigratorResult = { success: true; backfills: BackfillResults };

/** Runs every pending Drizzle migration, then the app's backfills. It throws if the migration fails. */
export function createLibsqlMigratorHandler({
  createClient,
  config,
  migrationsFolder = "./drizzle",
  backfills = [],
  onProblems,
  onError,
}: LibsqlMigratorOptions): () => Promise<LibsqlMigratorResult> {
  return async function handler() {
    const client = createClient(typeof config === "function" ? config() : config);
    try {
      await migrate(drizzle(client), { migrationsFolder });
    } finally {
      client.close();
    }
    const results = await runBackfills(backfills, { onProblems, onError });
    console.log("migrator success", JSON.stringify(results));
    return { success: true, backfills: results };
  };
}
