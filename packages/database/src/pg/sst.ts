/** The migrator's Lambda handler, as `sstAppInfra` generates it for the `pgDatabase()` plugin */
import { sstSecrets } from "@ballast-js/config/sst-secrets";
import { deployedPgMigrator, type DeployedPgMigratorOptions } from "./deployed.js";

export type { DeployedPgMigratorOptions };

/** `createPgMigratorHandler`, connecting to the `DATABASE_URL` setting, which is usually a linked secret */
export function createSstMigrator(options?: DeployedPgMigratorOptions) {
  return deployedPgMigrator(sstSecrets, options);
}
