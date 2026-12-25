/**
 * What a container build generates for the `pgDatabase()` plugin. Secrets come from the environment, and nothing here
 * needs SST.
 */
import { envSecrets } from "@ballast-js/config/env";
import { deployedPgLock, deployedPgMigrator, type DeployedPgMigratorOptions } from "./deployed.js";

export function createNodeMigrator(options?: DeployedPgMigratorOptions) {
  return deployedPgMigrator(envSecrets, options);
}

export function createNodeLock(options?: Pick<DeployedPgMigratorOptions, "poolConfig">) {
  return deployedPgLock(envSecrets, options);
}
