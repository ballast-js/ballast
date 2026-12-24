/** What a deploy generates for the `database()` plugin, whatever it deploys to */
import { secret } from "@ballast-js/config";
import { loadEnv, type SecretsAdapter } from "@ballast-js/config/env";
import type { ErrorReporter } from "@ballast-js/core/errors";
import { Pool, type PoolConfig } from "pg";
import { createMigratorHandler, type Backfills, type BackfillHooks } from "./migrator.js";

export type DeployedMigratorOptions = {
  /** The settings for the migration's pool, from the database's URL. Without it, the URL is used as it is. */
  poolConfig?: (connectionString: string) => PoolConfig;
  backfills?: Backfills;
  migrationsFolder?: string;
  /** Where backfill problems are reported, besides the logs */
  errors?: ErrorReporter;
};

/** Backfill problems go to the logs, and to the error tracker when there is one */
function hooks(errors: ErrorReporter | undefined): BackfillHooks {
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

const databaseUrl = (secrets: SecretsAdapter) => () => loadEnv({ DATABASE_URL: secret() }, { secrets }).DATABASE_URL;

/** `createMigratorHandler`, connecting to the `DATABASE_URL` setting */
export function deployedMigrator(
  secrets: SecretsAdapter,
  { poolConfig, errors, ...options }: DeployedMigratorOptions = {},
) {
  const url = databaseUrl(secrets);
  return createMigratorHandler({
    ...options,
    ...hooks(errors),
    ...(poolConfig ? { poolConfig: () => poolConfig(url()) } : { connectionString: url }),
  });
}

/**
 * Runs `run` while holding the lock on `key`, unless something else holds it. Resolves to whether it ran. The lock is a
 * transaction's, so it works through a connection pooler, and goes if the process dies.
 */
export function deployedLock(secrets: SecretsAdapter, { poolConfig }: Pick<DeployedMigratorOptions, "poolConfig"> = {}) {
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
