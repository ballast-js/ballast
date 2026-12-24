import type { ReleaseTaskNeed } from "@ballast-js/core/needs";
import type { BallastPlugin } from "@ballast-js/core/plugin";

export type DatabaseMigratorOptions = {
  /**
   * A module whose default export takes the database's URL and returns the settings for the migration's pool (a
   * `PoolConfig` from `pg`), for TLS settings and the like. Keep `PG_UTC_OPTIONS` in them. A path starting with `.` is
   * from the app's root.
   */
  poolConfig?: string;
  /** A module whose default export is the app's `Backfills`, run in order after the SQL migrations */
  backfills?: string;
  /** The Drizzle migrations folder, from the app's root. Defaults to `drizzle`. */
  migrationsFolder?: string;
};

export type DatabasePluginOptions = {
  /**
   * Run the Drizzle migrations on every deploy, before the new code goes live. `true` connects to the `DATABASE_URL`
   * setting as it is.
   */
  migrator?: boolean | DatabaseMigratorOptions;
};

export type DatabaseDeployOptions = {
  /** What the migrator needs beyond what every function gets */
  function?: Record<string, unknown>;
};

/**
 * For `ballast.config.ts`: sets up the server build so database queries can be traced, and with `migrator`, has
 * `appInfra` create the migrator, which the web app and everything else that runs app code waits for.
 *
 * ```ts
 * database({ migrator: { backfills: "./app/lib/backfills" } })
 * ```
 */
export function database({
  migrator,
}: DatabasePluginOptions = {}): BallastPlugin<"database", DatabaseDeployOptions> {
  return {
    name: "database",
    vite: { module: "@ballast-js/database/vite" },
    ...(migrator ? { needs: [migration(migrator === true ? {} : migrator)] } : {}),
  };
}

function migration({ poolConfig, backfills, migrationsFolder }: DatabaseMigratorOptions): ReleaseTaskNeed {
  const modules = Object.entries({ poolConfig, backfills }).filter((entry): entry is [string, string] => !!entry[1]);
  const properties = [
    ...modules.map(([name]) => name),
    ...(migrationsFolder ? [`migrationsFolder: ${JSON.stringify(migrationsFolder)}`] : []),
    "errors: ballastErrors",
  ];
  return {
    kind: "releaseTask",
    name: "Migrator",
    handlerFile: "migrate",
    directory: migrationsFolder ?? "drizzle",
    lambda: {
      imports: [
        { names: "{ createDeployedMigrator }", from: "@ballast-js/database/lambda" },
        ...modules.map(([names, from]) => ({ names, from })),
      ],
      expression: `createDeployedMigrator({ ${properties.join(", ")} })`,
      usesErrors: true,
    },
  };
}
