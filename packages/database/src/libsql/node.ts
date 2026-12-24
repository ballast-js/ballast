/** What a container build generates for the `libsqlDatabase()` plugin */
import { createClient } from "@libsql/client";
import { envSecrets } from "@ballast-js/config/env";
import { deployedLibsqlMigrator, type DeployedLibsqlMigratorOptions } from "./deployed.js";

export function createNodeMigrator(options?: DeployedLibsqlMigratorOptions) {
  return deployedLibsqlMigrator(createClient, envSecrets, options);
}
