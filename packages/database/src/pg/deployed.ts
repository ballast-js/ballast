/** What a deploy generates for the `pgDatabase()` plugin, whatever it deploys to */
import { secret } from "@ballast-js/config";
import { loadEnv, type SecretsAdapter } from "@ballast-js/config/env";
import type { ErrorReporter } from "@ballast-js/core/errors";
import { Pool, type PoolConfig } from "pg";
import { backfillHooks, type Backfills } from "../backfills.js";
import { createPgMigratorHandler } from "./migrator.js";

export type DeployedPgMigratorOptions = {
  /** The settings for the migration's pool, from the database's URL. Without it, the URL is used as it is. */
  poolConfig?: (connectionString: string) => PoolConfig;
  backfills?: Backfills;
  migrationsFolder?: string;
  /** Where backfill problems are reported, besides the logs */
  errors?: ErrorReporter;
};

const databaseUrl = (secrets: SecretsAdapter) => () => loadEnv({ DATABASE_URL: secret() }, { secrets }).DATABASE_URL;

/** `createPgMigratorHandler`, connecting to the `DATABASE_URL` setting */
export function deployedPgMigrator(
  secrets: SecretsAdapter,
  { poolConfig, errors, ...options }: DeployedPgMigratorOptions = {},
) {
  const url = databaseUrl(secrets);
  return createPgMigratorHandler({
    ...options,
    ...backfillHooks(errors),
    ...(poolConfig ? { poolConfig: () => poolConfig(url()) } : { connectionString: url }),
  });
}

/**
 * Runs `run` while holding the lock on `key`, unless something else holds it. Resolves to whether it ran. The lock is a
 * transaction's, so it works through a connection pooler, and goes if the process dies.
 */
export function deployedPgLock(secrets: SecretsAdapter, { poolConfig }: Pick<DeployedPgMigratorOptions, "poolConfig"> = {}) {
  const url = databaseUrl(secrets);
  return async function withLock(key: string, run: () => Promise<void>): Promise<boolean> {
    const pool = new Pool({ ...(poolConfig ? poolConfig(url()) : { connectionString: url() }), max: 1 });
    try {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const { rows } = await client.query<{ locked: boolean }>(
          "select pg_try_advisory_xact_lock(hashtextextended($1, 0)) as locked",
          [key],
        );
        const locked = rows[0]?.locked === true;
        if (locked) await run();
        return locked;
      } finally {
        // Releases the lock. Nothing was written in this transaction.
        await client.query("rollback").catch(() => {});
        client.release();
      }
    } finally {
      await pool.end();
    }
  };
}
