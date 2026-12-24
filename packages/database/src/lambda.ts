/** The migrator's Lambda handler, as `appInfra` generates it for the `database()` plugin */
import { secret } from "@ballast-js/config";
import { loadEnv } from "@ballast-js/config/env";
import { sstSecrets } from "@ballast-js/config/sst-secrets";
import type { ErrorReporter } from "@ballast-js/core/errors";
import type { PoolConfig } from "pg";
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

/** `createMigratorHandler`, connecting to the `DATABASE_URL` setting, which is usually a linked secret */
export function createDeployedMigrator({ poolConfig, errors, ...options }: DeployedMigratorOptions = {}) {
  const url = () => loadEnv({ DATABASE_URL: secret() }, { secrets: sstSecrets }).DATABASE_URL;
  return createMigratorHandler({
    ...options,
    ...hooks(errors),
    ...(poolConfig ? { poolConfig: () => poolConfig(url()) } : { connectionString: url }),
  });
}
