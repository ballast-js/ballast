/** The migrator's Lambda handler, as `appInfra` generates it for the `libsqlDatabase()` plugin */
import { createClient } from "@libsql/client/web";
import { sstSecrets } from "@ballast-js/config/sst-secrets";
import { deployedLibsqlMigrator, type DeployedLibsqlMigratorOptions } from "./deployed.js";

export type { DeployedLibsqlMigratorOptions };

/** The migrator for a hosted database. A Lambda can't keep one in a file. */
export function createDeployedMigrator(options?: DeployedLibsqlMigratorOptions) {
  return deployedLibsqlMigrator(createClient, sstSecrets, options);
}
