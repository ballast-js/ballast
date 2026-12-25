import type { HandlerSource, ReleaseTaskNeed } from "@ballast-js/core/needs";
import type { BallastPlugin } from "@ballast-js/core/plugin";

export type PgMigratorPluginOptions = {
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

export type PgDatabasePluginOptions = {
  /**
   * Run the Drizzle migrations on every deploy, before the new code goes live. `true` connects to the `DATABASE_URL`
   * setting as it is.
   */
  migrator?: boolean | PgMigratorPluginOptions;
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
 * pgDatabase({ migrator: { backfills: "./app/lib/backfills" } })
 * ```
 */
export function pgDatabase({
  migrator,
}: PgDatabasePluginOptions = {}): BallastPlugin<"database", DatabaseDeployOptions> {
  const options = typeof migrator === "object" ? migrator : {};
  return {
    name: "database",
    vite: { module: "@ballast-js/database/vite" },
    needs: [
      ...(migrator ? [migration(options)] : []),
      {
        kind: "lock",
        node: generated("createNodeLock", "@ballast-js/database/pg/node", { poolConfig: options.poolConfig }),
      },
    ],
  };
}

export type LibsqlMigratorPluginOptions = {
  /**
   * A module whose default export takes the database's URL and token and returns the client's settings. A path starting
   * with `.` is from the app's root.
   */
  clientConfig?: string;
  /** A module whose default export is the app's `Backfills`, run in order after the SQL migrations */
  backfills?: string;
  /** The Drizzle migrations folder, from the app's root. Defaults to `drizzle`. */
  migrationsFolder?: string;
};

export type LibsqlDatabasePluginOptions = {
  /** Run the Drizzle migrations on every deploy, before the new code goes live */
  migrator?: boolean | LibsqlMigratorPluginOptions;
};

/**
 * For `ballast.config.ts`, in place of `pgDatabase()`, for a SQLite database reached through libSQL: a file in a
 * container, or a hosted one such as Turso. It provides no lock, so run one worker.
 *
 * ```ts
 * libsqlDatabase({ migrator: true })
 * ```
 */
export function libsqlDatabase({
  migrator,
}: LibsqlDatabasePluginOptions = {}): BallastPlugin<"database", DatabaseDeployOptions> {
  const { clientConfig, backfills, migrationsFolder } = typeof migrator === "object" ? migrator : {};
  return {
    name: "database",
    vite: { module: "@ballast-js/database/vite" },
    needs: migrator
      ? [releaseTask("@ballast-js/database/libsql", { clientConfig, backfills }, migrationsFolder)]
      : [],
  };
}

function migration({ poolConfig, backfills, migrationsFolder }: PgMigratorPluginOptions): ReleaseTaskNeed {
  return releaseTask("@ballast-js/database/pg", { poolConfig, backfills }, migrationsFolder);
}

/** The migrator's release step, from the `lambda` and `node` modules under `from` */
function releaseTask(
  from: string,
  modules: Record<string, string | undefined>,
  migrationsFolder: string | undefined,
): ReleaseTaskNeed {
  const task = (factory: string, module: string) =>
    generated(factory, `${from}/${module}`, modules, [
      ...(migrationsFolder ? [`migrationsFolder: ${JSON.stringify(migrationsFolder)}`] : []),
      "errors: ballastErrors",
    ]);
  return {
    kind: "releaseTask",
    name: "Migrator",
    handlerFile: "migrate",
    directory: migrationsFolder ?? "drizzle",
    lambda: { ...task("createDeployedMigrator", "lambda"), usesErrors: true },
    node: { ...task("createNodeMigrator", "node"), usesErrors: true },
  };
}

/** A call to `factory`, passing it the default exports of the app's `modules`, under their names */
function generated(
  factory: string,
  from: string,
  modules: Record<string, string | undefined>,
  properties: string[] = [],
): HandlerSource {
  const given = Object.entries(modules).filter((entry): entry is [string, string] => !!entry[1]);
  const all = [...given.map(([name]) => name), ...properties];
  return {
    imports: [{ names: `{ ${factory} }`, from }, ...given.map(([names, module]) => ({ names, from: module }))],
    expression: `${factory}(${all.length ? `{ ${all.join(", ")} }` : ""})`,
  };
}
