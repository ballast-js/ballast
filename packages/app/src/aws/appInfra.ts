/**
 * Wires an app's Ballast packages together in `sst.config.ts`: the web app and what the app's plugins create, with the
 * rules that tie them together applied once.
 *
 * Published as TypeScript source, not compiled: `sst`, `aws` and `$util` are globals that SST generates inside each
 * app, so only the app can type-check this file. Import it dynamically inside `run()` in `sst.config.ts`:
 *
 * ```ts
 * const { sstAppInfra } = await import("@ballast-js/app/sst");
 * const { manifest } = await import("./app/config/manifest");
 *
 * const app = await sstAppInfra({
 *   manifest,
 *   values: { SENTRY_DSN: "..." },
 *   web: { name: "MyApp", args: { domain: ... } },
 * });
 * ```
 *
 * What it does, so that the app doesn't have to remember to:
 *
 * - **Everything that runs app code waits for the migrator** (from `pgDatabase()`'s `migrator` option): the web app, the
 *   job consumer and every sweep depend on its invocation, so none of them can start before the schema they expect.
 * - **Every function gets the same environment, links and permissions**: the app's full set of settings and secrets,
 *   not a per-function subset. Each of them loads the whole manifest, so a subset only breaks the day a code path
 *   reaches a setting it lacks.
 * - **Secrets are linked to the web app's server function alone**, never to the component, which would also put their
 *   values in the build command's environment (where `sst diff` prints them). Under `sst dev` the dev server is the
 *   component, so they're linked there.
 * - **Dot-paths are answered 404 at CloudFront** (`/.env`, `/.git/config` and the like, but not `/.well-known/`), so
 *   that scanners don't reach the web function. `web.blockDotPaths: false` turns it off.
 * - **You're told when the web function has no concurrency limit**, as a burst of requests can then use up a
 *   database's connections. `web.concurrency` sets one, or says that none is meant.
 * - **What each package needs**: they come from plugins, such as `pgDatabase()`, which creates the migrator, `sqsJobs()`,
 *   which creates a queue and its consumer, and `sweeps()`. What depends on the stage goes in `pluginOptions`.
 *
 * `transforms` adjust the environment, permissions, installed packages and functions' args. An app with a
 * `ballast.config.ts` passes it in place of `manifest`, and its plugins' transforms run first:
 *
 * ```ts
 * const { default: config } = await import("./ballast.config");
 * const app = await sstAppInfra({ config, ... });
 * ```
 *
 * To report to Sentry, list `sentry()` from `@ballast-js/errors/sentry/plugin` in the config.
 *
 * These are plain functions, not a Pulumi component, so that resources keep the URNs of ones declared directly in
 * `sst.config.ts`: adopting it replaces nothing.
 */
import type { Manifest } from "@ballast-js/config";
import type { SstDeployValues } from "@ballast-js/config/sst";
import type {
  BallastConfig,
  BallastPlugin,
  PluginDeployOptions,
} from "@ballast-js/core/plugin";
import type {
  SstAppInfraTransforms,
  SstInfraFunctionArgs,
  SstInfraInstallContext,
} from "@ballast-js/core/sst";
import type { HandlerSource, NativePackageNeed } from "@ballast-js/core/needs";
import { applyTransformList, joinTransforms } from "@ballast-js/core/transforms";
import { writeHandler } from "./handlers.js";
import { loadInfraTransforms } from "./infraConfig.js";
import { provide, type Provided, type ProvidingApp } from "./provide.js";

// For an app that declares these itself rather than through its plugins
export * from "./jobsInfra.js";
export * from "./migrator.js";

type FunctionArgs = sst.aws.FunctionArgs;
type ResourceOpts = ConstructorParameters<typeof sst.aws.Function>[2];
type WebArgs = NonNullable<ConstructorParameters<typeof sst.aws.React>[1]>;

/** CloudFront Function code, run for each request: 404 for a dot-file or dot-folder anywhere but `/.well-known/` itself */
const BLOCK_DOT_PATHS = `
if (/\\/\\./.test(event.request.uri.replace(/^\\/\\.well-known\\//, "/"))) {
  return { statusCode: 404, statusDescription: "Not Found" };
}
`;

/** The web function's reserved concurrency: given, or worked out from what the database can take. `false` for no limit. */
export type WebConcurrency =
  | number
  | {
      /**
       * How many database connections the app's functions may hold in all. The web function gets what the jobs consumer
       * and sweeps leave. Leave room for whatever else connects, such as the migrator.
       */
      databaseConnections: number;
      /** The most that each Lambda's pool opens: its `max`, which is 3 for `createPgPool`'s default */
      poolSize: number;
    }
  | false;

/** `others` is the most Lambdas besides the web function's that can run at once, which a budget leaves room for */
function reservedConcurrency(concurrency: WebConcurrency | undefined, others: number) {
  if (concurrency === undefined || concurrency === false) return undefined;
  const budget = typeof concurrency === "object";
  if (budget && others === Infinity) {
    throw new Error(
      "web.concurrency can't be worked out from a connection budget while nothing limits the jobs consumer: set pluginOptions.jobs.maximumConsumers",
    );
  }
  const reserved = budget ? Math.floor(concurrency.databaseConnections / concurrency.poolSize) - others : concurrency;
  // 0 would stop the function from ever running
  if (!Number.isInteger(reserved) || reserved < 1) {
    throw new Error(
      `web.concurrency has to allow at least 1 Lambda, as a whole number, but ${JSON.stringify(concurrency)} gives ${reserved}` +
        (budget && others ? `, after ${others} for the jobs consumer and sweeps` : ""),
    );
  }
  return reserved;
}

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

export type SstAppInfraOptions<
  M extends Manifest,
  Plugins extends readonly BallastPlugin[] = readonly BallastPlugin[],
> = ManifestSource<M, Plugins> & {
  /** Values for the manifest's settings. Plugins fill in their own. A secret given one isn't read from `sst secret set`. */
  values: SstDeployValues<M>;
  /** Added to every function's environment, after the manifest's: things that aren't settings, such as `NODE_EXTRA_CA_CERTS`. */
  environment?: Record<string, $util.Input<string>>;
  /** Resources every function is given access to (a bucket, say). Secrets are linked as described above, and need not be listed. */
  links?: unknown[];
  /** AWS permissions every function is given. Plugins add their own. */
  permissions?: Permission[];
  /**
   * The Lambda runtime for every function, the web server's included, such as `nodejs24.x`. A function's own `runtime`
   * wins over it. Without either, SST picks.
   */
  runtime?: NonNullable<NonNullable<WebArgs["server"]>["runtime"]>;
  /** Files bundled with every function, such as a database CA certificate. The migrator gets the migrations folder by itself. */
  copyFiles?: CopyFile[];
  /** Resource options for everything created here, such as a region's provider. */
  opts?: ResourceOpts;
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
    /**
     * Answer 404 at CloudFront to any path with a dot-file or dot-folder, such as `/.env`, except under `/.well-known/`.
     * On by default, and runs before `args.edge.viewerRequest.injection`. A site served through a `Router` isn't
     * covered, as its edge code belongs to the `Router`.
     */
    blockDotPaths?: boolean;
    /**
     * The most web Lambdas that can run at once (in each region), so that a burst of requests can't use up the database's
     * connections. There's no limit by default, and a deploy says so until this is given: `false` means none is meant.
     * Reserving concurrency takes it from the AWS account's pool, of which 100 has to stay unreserved.
     */
    concurrency?: WebConcurrency;
    /** Files bundled with the web function alone, after `copyFiles` */
    copyFiles?: CopyFile[];
    /** Last word on the server function's args, after everything here has been applied */
    transformServer?: (args: FunctionArgs) => void;
  };
  transforms?: SstAppInfraTransforms<$util.Input<string>>;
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

export async function sstAppInfra<
  M extends Manifest,
  const Plugins extends readonly BallastPlugin[] = readonly BallastPlugin[],
>(options: SstAppInfraOptions<M, Plugins>) {
  const { values, links = [], copyFiles = [], opts } = options;
  // Checked here too, as SST doesn't type-check `sst.config.ts`
  if (!options.config === !options.manifest) {
    throw new Error("sstAppInfra takes either the Ballast config or a manifest");
  }
  // Without this, an app that still passes one of these would deploy without what it asked for
  if ("migrator" in options && (options as Record<string, unknown>)["migrator"]) {
    throw new Error(
      "sstAppInfra no longer takes `migrator`: pass `migrator` to the pgDatabase() plugin in ballast.config.ts, and sstAppInfra the config",
    );
  }
  for (const [name, factory] of [["mail", "sesMail"], ["images", "images"], ["jobs", "sqsJobs"], ["sweeps", "sweeps"]] as const) {
    if (name in options && (options as Record<string, unknown>)[name]) {
      throw new Error(
        `sstAppInfra no longer takes \`${name}\`: list the ${factory}() plugin in ballast.config.ts and pass sstAppInfra the config`,
      );
    }
  }
  const manifest = options.config ? options.config.manifest : options.manifest;
  const plugins: readonly BallastPlugin[] = options.config?.plugins ?? [];
  const pluginOptions: Record<string, unknown> = options.pluginOptions ?? {};
  for (const name of Object.keys(pluginOptions)) {
    if (!plugins.some((plugin) => plugin.name === name && plugin.needs?.some((need) => need.kind !== "nativePackage" && need.kind !== "lock"))) {
      throw new Error(
        `pluginOptions.${name} is for a plugin that the config doesn't list, or that takes no options`,
      );
    }
  }
  const pluginTransforms = options.config
    ? await loadInfraTransforms($cli.paths.root, plugins)
    : [];
  const transforms = joinTransforms<SstAppInfraTransforms<$util.Input<string>>>([
    // What a plugin's module gives can't be checked here, only trusted
    ...(pluginTransforms as SstAppInfraTransforms<$util.Input<string>>[]),
    options.transforms ?? {},
  ]);
  const { sstConfigInfra } = await import("@ballast-js/config/sst");

  // What plugins need comes first: what's created for it can be one of the app's settings, such as a queue's URL
  const resources: (Provided & { name: string })[] = [];
  const nativePackages: NativePackageNeed[] = [];
  for (const plugin of plugins) {
    for (const need of plugin.needs ?? []) {
      if (need.kind === "nativePackage") {
        nativePackages.push(need);
        continue;
      }
      // EventBridge runs each sweep once, so there's nothing to lock
      if (need.kind === "lock") continue;
      // Each is returned under its plugin's name
      if (resources.some((resource) => resource.name === plugin.name)) {
        throw new Error(`The ${plugin.name} plugin needs more than one piece of infrastructure, which sstAppInfra can't provide yet`);
      }
      const deploy = pluginOptions[plugin.name] as Parameters<typeof provide>[2];
      resources.push({ name: plugin.name, ...provide(plugin.name, need, deploy, opts) });
    }
  }
  const hasQueue = resources.some((resource) => resource.runsJobs);

  const reserved = reservedConcurrency(
    options.web.concurrency,
    resources.reduce((total, resource) => total + (resource.maxLambdas ?? 0), 0),
  );

  // The app's own declaration of a setting wins over a plugin's
  const settings = Object.assign({}, ...plugins.map((plugin) => plugin.settings), manifest) as M;
  const config = sstConfigInfra(settings, {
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

  const installFor = (role: SstInfraInstallContext["role"]) =>
    applyTransformList<string[], [SstInfraInstallContext]>(
      // Jobs run in the queue's consumer, or without one in the web function
      role === (hasQueue ? "jobsConsumer" : "web") ? nativePackages.map((need) => need.package) : [],
      transforms.install,
      { stage: $app.stage, role, jobs: hasQueue },
    );

  // What every function that runs app code is given
  const shared = (
    role: SstInfraInstallContext["role"],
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
        ...(options.runtime ? [{ runtime: options.runtime }] : []),
        ...extras,
      ),
      permissions,
    };
    const fn: typeof base & SstInfraFunctionArgs = base;
    return {
      ...fn,
      ...applyTransformList<SstInfraFunctionArgs>(fn, transforms.function),
    };
  };

  const jobModules = plugins.flatMap((plugin) => plugin.jobModules ?? []);
  // Without a consumer, the jobs they define would never run
  if (jobModules.length > 0 && !hasQueue) {
    const names = plugins.filter((plugin) => plugin.jobModules?.length).map((plugin) => `the ${plugin.name} plugin`);
    throw new Error(`${names.join(", ")} defines background jobs: list the sqsJobs() plugin in ballast.config.ts`);
  }
  const generate = (name: string, source: HandlerSource) => writeHandler($cli.paths.root, name, source, plugins);
  const appWith = (dependsOn: unknown[]): ProvidingApp => ({
    functionArgs: (role: SstInfraInstallContext["role"], extras?: object) =>
      shared(role, extras as FunctionExtras | undefined),
    dependsOn,
    jobModules,
    handler: generate,
  });

  // What has to exist before any app code runs, such as a migration, comes first
  const prepared = resources.map((resource) => resource.prepare?.(appWith([])));
  const dependsOn = prepared.flatMap((result) => result?.waitFor ?? []);

  const created: Record<string, unknown> = Object.fromEntries(
    resources.map((resource, i) => [
      resource.name,
      resource.create?.(appWith(dependsOn)) ?? prepared[i]?.created,
    ]),
  );

  const webInstall = installFor("web");

  // A site served through a Router can't have `edge` of its own: SST refuses it
  const blockDotPaths =
    (options.web.blockDotPaths ?? true) && !options.web.args?.router && !options.web.args?.route;
  const edge = blockDotPaths
    ? $resolve([options.web.args?.edge]).apply(([edge]) => ({
        ...edge,
        viewerRequest: {
          ...edge?.viewerRequest,
          injection: BLOCK_DOT_PATHS + (edge?.viewerRequest?.injection ?? ""),
        },
      }))
    : options.web.args?.edge;

  const web = new sst.aws.React(
    options.web.name,
    {
      ...options.web.args,
      ...(options.runtime ? { server: { runtime: options.runtime, ...options.web.args?.server } } : {}),
      ...(edge ? { edge } : {}),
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
          if (reserved !== undefined) args.concurrency = { reserved };
          // SST reads `args` itself, so the result goes back into it. The transforms get a copy, so that what they were given
          // doesn't change under them: a build hook that calls the one before it would otherwise find itself.
          Object.assign(args, applyTransformList({ ...args }, transforms.webServer));
          options.web.transformServer?.(args);
          // Checked last, as a transform may have set a limit of its own
          if (options.web.concurrency === undefined && !args.concurrency) {
            console.warn(
              `${options.web.name} has no concurrency limit, so a burst of requests can start enough Lambdas to use up ` +
                "your database's connections. Set web.concurrency in sstAppInfra, or set it to false if you mean to have none.",
            );
          }
        },
      },
    },
    { ...opts, dependsOn: dependsOn as sst.aws.Function[] },
  );

  return {
    config,
    environment,
    permissions,
    /** What each plugin created, under the plugin's name */
    resources: created,
    web,
  };
}
