/**
 * The SST infrastructure for `createPgMigratorHandler`: the migrator function, and an invocation of it on every deploy.
 *
 * Published as TypeScript source, not compiled: `sst` and `aws` are globals that SST generates inside each app, so only
 * the app can type-check this file. Import it dynamically inside `run()` in `sst.config.ts`:
 *
 * ```ts
 * const { databaseMigratorInfra } = await import("@ballast-js/app/sst");
 * ```
 *
 * These are plain functions, not a Pulumi component, so that resources keep the URNs of ones declared directly in
 * `sst.config.ts`: adopting it replaces nothing.
 */

export type DatabaseMigratorArgs = Omit<
  sst.aws.FunctionArgs,
  "timeout" | "copyFiles"
> & {
  /** Files to bundle besides the migrations, such as a database CA certificate. */
  copyFiles?: { from: string; to?: string }[];
};

export type DatabaseMigratorInfraOptions = {
  /** What the function and its run are named from: `<name>Fn` and `<name>Invocation`. */
  name?: string;
  /** The Drizzle migrations folder, which must match `createPgMigratorHandler`'s `migrationsFolder`. */
  migrationsFolder?: string;
  /** Resource options for everything created here, such as a region's provider. */
  opts?: ConstructorParameters<typeof sst.aws.Function>[2];
};

/**
 * Creates the migrator function and runs it during this deploy.
 *
 * **Everything that runs the new code must depend on `invocation`** (the web app, queue consumers, scheduled jobs), or
 * it can start before the schema has changed:
 *
 * ```ts
 * new sst.aws.React("App", { ... }, { dependsOn: [migrator.invocation] });
 * ```
 */
export function databaseMigratorInfra(
  { copyFiles = [], ...args }: DatabaseMigratorArgs,
  { name = "Migrator", migrationsFolder = "drizzle", opts }: DatabaseMigratorInfraOptions = {},
) {
  // The handler looks for the folder at the same relative path inside the bundle.
  const target = `./${migrationsFolder.replace(/^\.\//, "")}`;
  const migrator = new sst.aws.Function(
    `${name}Fn`,
    {
      ...args,
      // Long enough for a slow index build or backfill.
      timeout: "10 minutes",
      copyFiles: [
        ...copyFiles.filter((file) => (file.to ?? file.from) !== target),
        { from: migrationsFolder, to: target },
      ],
    },
    opts,
  );

  const invocation = new aws.lambda.Invocation(
    `${name}Invocation`,
    {
      functionName: migrator.name,
      // Changes on every deploy, which is what makes the function run again.
      input: JSON.stringify({ now: new Date().toISOString() }),
    },
    opts,
  );

  return { function: migrator, invocation };
}
