/**
 * Wires an app's Ballast packages together in `sst.config.ts`: the migrator, the web app, the scheduled sweeps, and
 * what the app's plugins create, with the rules that tie them together applied once.
 *
 * Published as TypeScript source, not compiled: `sst`, `aws` and `$util` are globals that SST generates inside each
 * app, so only the app can type-check this file. Import it dynamically inside `run()` in `sst.config.ts`:
 *
 * ```ts
 * const { appInfra } = await import("@ballast-js/app/sst");
 * const { manifest } = await import("./app/config/manifest");
 *
 * const app = await appInfra({
 *   manifest,
 *   values: { SENTRY_DSN: "..." },
 *   migrator: { handler: "app/handlers/migrate.handler" },
 *   web: { name: "MyApp", args: { domain: ... } },
 * });
 * ```
 *
 * What it does, so that the app doesn't have to remember to:
 *
 * - **Everything that runs app code waits for the migrator**: the web app, the job consumer and every sweep depend on
 *   its invocation, so none of them can start before the schema they expect.
 * - **Every function gets the same environment, links and permissions**: the app's full set of settings and secrets,
 *   not a per-function subset. Each of them loads the whole manifest, so a subset only breaks the day a code path
 *   reaches a setting it lacks.
 * - **Secrets are linked to the web app's server function alone**, never to the component, which would also put their
 *   values in the build command's environment (where `sst diff` prints them). Under `sst dev` the dev server is the
 *   component, so they're linked there.
 * - **What each package needs**: they come from plugins, such as `jobs()`, which creates a queue and its
 *   consumer. What depends on the stage goes in `pluginOptions`.
 *
 * `transforms` adjust the environment, permissions, installed packages and functions' args. An app with a
 * `ballast.config.ts` passes it in place of `manifest`, and its plugins' transforms run first:
 *
 * ```ts
 * const { default: config } = await import("./ballast.config");
 * const app = await appInfra({ config, ... });
 * ```
 *
 * To report to Sentry, list `sentry()` from `@ballast-js/errors/sentry/plugin` in the config.
 *
 * These are plain functions, not a Pulumi component, so that resources keep the URNs of ones declared directly in
 * `sst.config.ts`: adopting it replaces nothing.
 */
import type { Manifest } from "@ballast-js/config";
import type { DeployValues } from "@ballast-js/config/sst";
import type {
  BallastConfig,
  BallastPlugin,
  PluginDeployOptions,
} from "@ballast-js/core/plugin";
import type {
  AppInfraTransforms,
  InfraFunctionArgs,
  InfraInstallContext,
  InfraResource,
} from "@ballast-js/core/sst";
import { applyTransformList, joinTransforms } from "@ballast-js/core/transforms";
import type { SweepSchedules } from "@ballast-js/jobs/sweeps";
import { writeHandler } from "./handlers.js";
import { loadInfraTransforms } from "./infraConfig.js";

type FunctionArgs = sst.aws.FunctionArgs;
type ResourceOpts = ConstructorParameters<typeof sst.aws.Function>[2];
type WebArgs = NonNullable<ConstructorParameters<typeof sst.aws.React>[1]>;

export type CopyFile = { from: string; to?: string };

export type Permission = {
  actions: string[];
  resources: $util.Input<string>[];
};

type Loader =
  "file" | "text" | "binary" | "base64" | "dataurl" | "copy" | "empty" | "json";

export type Nodejs = {
  sourcemap?: boolean;
  /** Packages installed for the function's architecture instead of bundled, such as native modules */
  install?: string[];
  loader?: Record<string, Loader>;
};

/** What one function needs beyond what every function gets. It's added to the shared settings, not a replacement for them. */
export type FunctionExtras = Omit<
  FunctionArgs,
  | "handler"
  | "link"
  | "copyFiles"
  | "nodejs"
  | "environment"
  | "permissions"
  | "hook"
  | "runtime"
> & {
  link?: unknown[];
  copyFiles?: CopyFile[];
  nodejs?: Nodejs;
  environment?: Record<string, $util.Input<string>>;
};

/** Where the settings come from: the Ballast config, or the manifest alone for an app without one */
type ManifestSource<
  M extends Manifest,
  Plugins extends readonly BallastPlugin[],
> =
  | {
      /** The app's `ballast.config.ts`. Its manifest is used, and its plugins' `infra` transforms. */
      config: BallastConfig<M, Plugins>;
      manifest?: never;
      /** What plugins need that's only known here, such as a stage's alarm topic. Keyed by plugin name. */
      pluginOptions?: PluginDeployOptions<Plugins>;
    }
  | {
      /** The app's settings, as validated at run time. Creates the SST secrets, and the environment every function gets. */
      manifest: M;
      config?: never;
      pluginOptions?: never;
    };

export type AppInfraOptions<
  M extends Manifest,
  Plugins extends readonly BallastPlugin[] = readonly BallastPlugin[],
> = ManifestSource<M, Plugins> & {
  /** Values for the manifest's settings that aren't secrets. Plugins fill in their own. */
  values: DeployValues<M>;
  /** Added to every function's environment, after the manifest's: things that aren't settings, such as `NODE_EXTRA_CA_CERTS`. */
  environment?: Record<string, $util.Input<string>>;
  /** Resources every function is given access to (a bucket, say). Secrets are linked as described above, and need not be listed. */
  links?: unknown[];
  /** AWS permissions every function is given. Plugins add their own. */
  permissions?: Permission[];
  /** Files bundled with every function, such as a database CA certificate. The migrations folder is bundled with the migrator already. */
  copyFiles?: CopyFile[];
  /** Resource options for everything created here, such as a region's provider. */
  opts?: ResourceOpts;
  migrator: {
    handler: string;
    /** The Drizzle migrations folder, as `databaseMigratorInfra` takes it */
    migrationsFolder?: string;
    function?: FunctionExtras;
  };
  /** Scheduled sweeps. Needs `@ballast-js/jobs`. */
  sweeps?: {
    schedules: SweepSchedules;
    /** The directory holding a `<sweep name>.ts` per sweep */
    handlerDir: string;
    function?: FunctionExtras;
  };
  web: {
    /** The component's SST name */
    name: string;
    /** Passed to `sst.aws.React`. `link`, `environment` and `transform` are managed here: use the options below. */
    args?: Omit<
      WebArgs,
      "link" | "environment" | "transform" | "permissions"
    > & {
      environment?: Record<string, $util.Input<string>>;
    };
    /** Files bundled with the web function alone, after `copyFiles` */
    copyFiles?: CopyFile[];
    /** Last word on the server function's args, after everything here has been applied */
    transformServer?: (args: FunctionArgs) => void;
  };
  transforms?: AppInfraTransforms<$util.Input<string>>;
};

/** `extras` on top of `base`, in order: what's a list or a record is added to, anything else replaces. */
function withExtras<
  Base extends {
    link: unknown[];
    copyFiles: CopyFile[];
    nodejs: Nodejs;
    environment: Record<string, $util.Input<string>>;
  },
>(base: Base, ...extras: (FunctionExtras | undefined)[]) {
  return extras.reduce<Base & FunctionExtras>((merged, next) => {
    if (!next) return merged;
    const { link, copyFiles, nodejs, environment, ...rest } = next;
    const install = [
      ...(merged.nodejs.install ?? []),
      ...(nodejs?.install ?? []),
    ];
    return {
      ...merged,
      ...rest,
      link: [...merged.link, ...(link ?? [])],
      copyFiles: [...merged.copyFiles, ...(copyFiles ?? [])],
      nodejs: {
        ...merged.nodejs,
        ...nodejs,
        ...(install.length ? { install } : {}),
      },
      environment: { ...merged.environment, ...environment },
    };
  }, base);
}

export async function appInfra<
  M extends Manifest,
  const Plugins extends readonly BallastPlugin[] = readonly BallastPlugin[],
>(options: AppInfraOptions<M, Plugins>) {
  const { values, links = [], copyFiles = [], opts } = options;
  // Checked here too, as SST doesn't type-check `sst.config.ts`
  if (!options.config === !options.manifest) {
    throw new Error("appInfra takes either the Ballast config or a manifest");
  }
  // Without this, an app that still passes one of these would deploy without what it asked for
  for (const name of ["mail", "images", "jobs"] as const) {
    if (name in options && (options as Record<string, unknown>)[name]) {
      throw new Error(
        `appInfra no longer takes \`${name}\`: list the ${name}() plugin in ballast.config.ts and pass appInfra the config`,
      );
    }
  }
  const manifest = options.config ? options.config.manifest : options.manifest;
  const plugins: readonly BallastPlugin[] = options.config?.plugins ?? [];
  const pluginOptions: Record<string, unknown> = options.pluginOptions ?? {};
  for (const name of Object.keys(pluginOptions)) {
    if (!plugins.some((plugin) => plugin.name === name && plugin.resources)) {
      throw new Error(
        `pluginOptions.${name} is for a plugin that the config doesn't list, or that takes no options`,
      );
    }
  }
  const pluginTransforms = options.config
    ? await loadInfraTransforms($cli.paths.root, plugins)
    : [];
  const transforms = joinTransforms<AppInfraTransforms<$util.Input<string>>>([
    // What a plugin's module gives can't be checked here, only trusted
    ...(pluginTransforms as AppInfraTransforms<$util.Input<string>>[]),
    options.transforms ?? {},
  ]);
  const { configInfra } = await import("@ballast-js/config/sst");
  const { databaseMigratorInfra } = await import("@ballast-js/database/sst");

  // Plugins' resources come first: what they create can be one of the app's settings, such as a queue's URL
  type Resource = InfraResource<
    unknown,
    unknown,
    $util.Input<string>,
    object,
    unknown
  >;
  const resources: (ReturnType<Resource> & { name: string })[] = [];
  for (const plugin of plugins) {
    if (!plugin.resources) continue;
    // What the module exports can't be checked here, only trusted
    const { default: resource } = (await plugin.resources.load()) as {
      default: Resource;
    };
    resources.push({
      name: plugin.name,
      ...resource(plugin.resources.options, pluginOptions[plugin.name], {
        opts,
      }),
    });
  }

  const config = configInfra(manifest, {
    ...Object.assign({}, ...resources.map((resource) => resource.settings)),
    ...values,
  });

  const environment = applyTransformList(
    {
      ...config.environment,
      ...options.environment,
    },
    transforms.environment,
    { stage: $app.stage },
  );

  const permissions: Permission[] = applyTransformList<Permission[]>(
    [
      ...(options.permissions ?? []),
      ...resources.flatMap((resource) => resource.permissions ?? []),
    ],
    transforms.permissions,
  );

  const installFor = (role: InfraInstallContext["role"]) =>
    applyTransformList<string[], [InfraInstallContext]>(
      [],
      transforms.install,
      { stage: $app.stage, role, jobs: resources.some((resource) => resource.runsJobs) },
    );

  // What every function that runs app code is given
  const shared = (
    role: InfraInstallContext["role"],
    ...extras: (FunctionExtras | undefined)[]
  ) => {
    const install = installFor(role);
    const base = {
      ...withExtras(
        {
          link: [...links, ...config.links],
          copyFiles,
          nodejs: { sourcemap: true } as Nodejs,
          environment,
        },
        ...(install.length ? [{ nodejs: { install } }] : []),
        ...extras,
      ),
      runtime: "nodejs22.x" as const,
      permissions,
    };
    const fn: typeof base & InfraFunctionArgs = base;
    return {
      ...fn,
      ...applyTransformList<InfraFunctionArgs>(fn, transforms.function),
    };
  };

  const migrator = databaseMigratorInfra(
    { handler: options.migrator.handler, ...shared("migrator", options.migrator.function) },
    { migrationsFolder: options.migrator.migrationsFolder, opts },
  );

  // Whatever runs app code must not start before the schema it expects
  const afterMigration = { dependsOn: [migrator.invocation] };

  const sweeps = options.sweeps
    ? (await import("@ballast-js/jobs/sst")).sweepsInfra(
        options.sweeps.schedules,
        {
          handlerDir: options.sweeps.handlerDir,
          function: shared("sweep", options.sweeps.function),
          opts: { ...opts, ...afterMigration },
        },
      )
    : undefined;

  const created: Record<string, unknown> = Object.fromEntries(
    resources.map((resource) => [
      resource.name,
      resource.create?.({
        functionArgs: (role, extras) =>
          shared(role, extras as FunctionExtras | undefined),
        dependsOn: [migrator.invocation],
        handler: (name, source) =>
          writeHandler($cli.paths.root, name, source, plugins),
      }),
    ]),
  );

  const webInstall = installFor("web");

  const web = new sst.aws.React(
    options.web.name,
    {
      ...options.web.args,
      // The secrets are linked to the server function alone (see `transform` below), except under `sst dev`, where the
      // dev server is the command this component's links are given to
      link: $dev ? [...links, ...config.links] : links,
      permissions,
      environment: {
        ...applyTransformList(environment, transforms.webBuildEnvironment, {
          stage: $app.stage,
        }),
        ...options.web.args?.environment,
      },
      transform: {
        server(args: FunctionArgs) {
          // Linked to the server function alone: linking the component would also give them to the build command
          args.link = $resolve([args.link]).apply(([link]) => [
            ...(link ?? []),
            ...config.links,
          ]);
          const existing = Array.isArray(args.copyFiles) ? args.copyFiles : [];
          args.copyFiles = [
            ...existing,
            ...copyFiles,
            ...(options.web.copyFiles ?? []),
          ];
          // SST re-bundles the server build, so the maps the Sentry Vite plugin uploads don't match what runs
          args.nodejs = $resolve([args.nodejs]).apply(([nodejs]) => {
            const existing = nodejs?.install;
            if (webInstall.length && existing && !Array.isArray(existing)) {
              throw new Error(
                `Can't add ${webInstall.join(", ")} to a web function whose nodejs.install is a record of versions`,
              );
            }
            return {
              ...nodejs,
              sourcemap: true,
              ...(webInstall.length
                ? {
                    install: [
                      ...(Array.isArray(existing) ? existing : []),
                      ...webInstall,
                    ],
                  }
                : {}),
            };
          });
          Object.assign(args, applyTransformList(args, transforms.webServer));
          options.web.transformServer?.(args);
        },
      },
    },
    { ...opts, ...afterMigration },
  );

  return {
    config,
    environment,
    permissions,
    migrator,
    /** What each plugin created, under the plugin's name */
    resources: created,
    sweeps,
    web,
  };
}
