/**
 * What the `database()` plugin creates in `appInfra`. Published as TypeScript source, like `./sst`, since it uses SST's
 * globals.
 */
import type { InfraResource } from "@ballast-js/core/sst";

import type { DatabaseDeployOptions, DatabaseMigratorOptions } from "./plugin.js";
import { databaseMigratorInfra, type DatabaseMigratorArgs, type DatabaseMigratorInfraOptions } from "./sst.js";

const databaseResource: InfraResource<
  DatabaseMigratorOptions,
  DatabaseDeployOptions,
  $util.Input<string>,
  Omit<DatabaseMigratorArgs, "handler">,
  unknown
> = ({ poolConfig, backfills, migrationsFolder }, deploy, { opts }) => ({
  prepare: ({ functionArgs, handler }) => {
    const modules = Object.entries({ poolConfig, backfills }).filter(
      (entry): entry is [string, string] => !!entry[1],
    );
    const properties = [
      ...modules.map(([name]) => name),
      ...(migrationsFolder ? [`migrationsFolder: ${JSON.stringify(migrationsFolder)}`] : []),
      "errors: ballastErrors",
    ];
    const migrator = databaseMigratorInfra(
      {
        handler: handler("migrate", {
          imports: [
            { names: "{ createDeployedMigrator }", from: "@ballast-js/database/lambda" },
            ...modules.map(([names, from]) => ({ names, from })),
          ],
          expression: `createDeployedMigrator({ ${properties.join(", ")} })`,
          usesErrors: true,
        }),
        ...functionArgs("migrator", deploy?.function),
      },
      { migrationsFolder, opts: opts as DatabaseMigratorInfraOptions["opts"] },
    );
    return { waitFor: [migrator.invocation], created: migrator };
  },
});

export default databaseResource;
