/** The migrator's Lambda handler, as `appInfra` generates it for the `database()` plugin */
import { sstSecrets } from "@ballast-js/config/sst-secrets";
import { deployedMigrator, type DeployedMigratorOptions } from "./deployed.js";

export type { DeployedMigratorOptions };

/** `createMigratorHandler`, connecting to the `DATABASE_URL` setting, which is usually a linked secret */
export function createDeployedMigrator(options?: DeployedMigratorOptions) {
  return deployedMigrator(sstSecrets, options);
}
