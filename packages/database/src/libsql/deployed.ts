/** What a deploy generates for the `libsqlDatabase()` plugin, whatever it deploys to */
import type { Client, Config } from "@libsql/client";
import { secret } from "@ballast-js/config";
import { loadEnv, type SecretsAdapter } from "@ballast-js/config/env";
import type { ErrorReporter } from "@ballast-js/core/errors";
import { backfillHooks, type Backfills } from "../backfills.js";
import { createLibsqlMigratorHandler } from "./migrator.js";

export type DeployedLibsqlMigratorOptions = {
  /**
   * The client's settings, from the database's URL and token. Without it, the `DATABASE_URL` and `DATABASE_AUTH_TOKEN`
   * settings are used as they are.
   */
  clientConfig?: (url: string, authToken: string | undefined) => Config;
  backfills?: Backfills;
  migrationsFolder?: string;
  /** Where backfill problems are reported, besides the logs */
  errors?: ErrorReporter;
};

export function deployedLibsqlMigrator(
  createClient: (config: Config) => Client,
  secrets: SecretsAdapter,
  { clientConfig, errors, ...options }: DeployedLibsqlMigratorOptions = {},
) {
  return createLibsqlMigratorHandler({
    ...options,
    ...backfillHooks(errors),
    createClient,
    config: () => {
      // A database in a file takes no token
      const env = loadEnv({ DATABASE_URL: secret(), DATABASE_AUTH_TOKEN: secret().optional() }, { secrets });
      return clientConfig
        ? clientConfig(env.DATABASE_URL, env.DATABASE_AUTH_TOKEN)
        : { url: env.DATABASE_URL, authToken: env.DATABASE_AUTH_TOKEN };
    },
  });
}
