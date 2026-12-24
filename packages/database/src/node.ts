/**
 * What a container build generates for the `database()` plugin. Secrets come from the environment, and nothing here
 * needs SST.
 */
import { envSecrets } from "@ballast-js/config/env";
import { deployedLock, deployedMigrator, type DeployedMigratorOptions } from "./deployed.js";

export function createNodeMigrator(options?: DeployedMigratorOptions) {
  return deployedMigrator(envSecrets, options);
}

export function createNodeLock(options?: Pick<DeployedMigratorOptions, "poolConfig">) {
  return deployedLock(envSecrets, options);
}
