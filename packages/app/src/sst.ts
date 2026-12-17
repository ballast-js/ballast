/**
 * Wires an app's Ballast packages together in `sst.config.ts`: the migrator, the web app, and optionally the jobs
 * queue and the scheduled sweeps, with the rules that tie them together applied once.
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
 *   sentry: { browserDsn: "..." },
 *   mail: true,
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
 * - **Sentry**: the environment and release every function reports under, source maps uploaded for every bundle SST
 *   builds, and the release finalized once, by the web function.
 * - **What each package needs**: `jobs` adds the queue's URL and the permission to send to it, `mail` the SES
 *   permissions, and `images` the sharp native module, in whichever function resizes images.
 *
 * These are plain functions, not a Pulumi component, so that resources keep the URNs of ones declared directly in
 * `sst.config.ts`: adopting it replaces nothing.
 */
import type { Manifest } from "@ballast-js/config";
import type { DeployValues } from "@ballast-js/config/sst";
import type { SweepSchedules } from "@ballast-js/jobs/sweeps";

type FunctionArgs = sst.aws.FunctionArgs;
type ResourceOpts = ConstructorParameters<typeof sst.aws.Function>[2];
type WebArgs = NonNullable<ConstructorParameters<typeof sst.aws.React>[1]>;

export type CopyFile = { from: string; to?: string };

export type Permission = {
  actions: string[];
  resources: $util.Input<string>[];
};

type Loader = "file" | "text" | "binary" | "base64" | "dataurl" | "copy" | "empty" | "json";

export type Nodejs = {
  sourcemap?: boolean;
  /** Packages installed for the function's architecture instead of bundled, such as native modules */
  install?: string[];
  loader?: Record<string, Loader>;
};

/** What one function needs beyond what every function gets. It's added to the shared settings, not a replacement for them. */
export type FunctionExtras = Omit<
  FunctionArgs,
  "handler" | "link" | "copyFiles" | "nodejs" | "environment" | "permissions" | "hook" | "runtime"
> & {
  link?: unknown[];
  copyFiles?: CopyFile[];
  nodejs?: Nodejs;
  environment?: Record<string, $util.Input<string>>;
};

export type AppInfraOptions<M extends Manifest> = {
  /** The app's settings, as validated at run time. Creates the SST secrets, and the environment every function gets. */
  manifest: M;
  /** Values for the manifest's settings that aren't secrets. `JOBS_QUEUE_URL` and `JOB_ADAPTER` are filled in for `jobs`. */
  values: DeployValues<M>;
  /** Added to every function's environment, after the manifest's: things that aren't settings, such as `NODE_EXTRA_CA_CERTS`. */
  environment?: Record<string, $util.Input<string>>;
  /** Resources every function is given access to (a bucket, say). Secrets are linked as described above, and need not be listed. */
  links?: unknown[];
  /** AWS permissions every function is given. See `mail` and `jobs`, which add their own. */
  permissions?: Permission[];
  /** Files bundled with every function, such as a database CA certificate. The migrations folder is bundled with the migrator already. */
  copyFiles?: CopyFile[];
  /** Resource options for everything created here, such as a region's provider. */
  opts?: ResourceOpts;
  /** Report errors to Sentry: tags every function's events with the stage and release, and uploads each bundle's source maps. Needs `@ballast-js/errors`. */
  sentry?: {
    /** Ships the browser SDK its DSN (a `VITE_SENTRY_DSN`), with the stage and release, in the web app's build */
    browserDsn?: $util.Input<string>;
  };
  /** The app sends email through SES */
  mail?: boolean;
  /** The app resizes images with `@ballast-js/attachments`, which needs sharp installed (it's native) where the work runs */
  images?: boolean;
  migrator: {
    handler: string;
    /** The Drizzle migrations folder, as `databaseMigratorInfra` takes it */
    migrationsFolder?: string;
    function?: FunctionExtras;
  };
  /** Background jobs on SQS. Needs `@ballast-js/jobs`. */
  jobs?: {
    /** The consumer Lambda's handler */
    handler: string;
    /** The queue's SST name, which its dead-letter queue and alarm are named from. Keep it short: see `jobsQueueInfra`. */
    name?: string;
    consumerTimeoutMinutes?: number;
    /** An SNS topic told when a job lands in the dead-letter queue */
    alarmTopicArn?: $util.Input<string>;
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
    args?: Omit<WebArgs, "link" | "environment" | "transform" | "permissions"> & {
      environment?: Record<string, $util.Input<string>>;
    };
    /** Files bundled with the web function alone, after `copyFiles` */
    copyFiles?: CopyFile[];
    /** Last word on the server function's args, after everything here has been applied */
    transformServer?: (args: FunctionArgs) => void;
  };
};

/** The release Sentry events are tagged with. It must match the one the web build's source maps are uploaded under. */
async function sentryRelease() {
  if (process.env["SENTRY_RELEASE"]) return process.env["SENTRY_RELEASE"];
  if (process.env["GITHUB_SHA"]) return process.env["GITHUB_SHA"];
  const { execSync } = await import("node:child_process");
  try {
    return execSync("git rev-parse HEAD", { encoding: "utf-8" }).trim();
  } catch {
    return undefined;
  }
}

/** `extras` on top of `base`, in order: what's a list or a record is added to, anything else replaces. */
function withExtras<Base extends { link: unknown[]; copyFiles: CopyFile[]; nodejs: Nodejs; environment: Record<string, $util.Input<string>> }>(
  base: Base,
  ...extras: (FunctionExtras | undefined)[]
) {
  return extras.reduce<Base & FunctionExtras>((merged, next) => {
    if (!next) return merged;
    const { link, copyFiles, nodejs, environment, ...rest } = next;
    const install = [...(merged.nodejs.install ?? []), ...(nodejs?.install ?? [])];
    return {
      ...merged,
      ...rest,
      link: [...merged.link, ...(link ?? [])],
      copyFiles: [...merged.copyFiles, ...(copyFiles ?? [])],
      nodejs: { ...merged.nodejs, ...nodejs, ...(install.length ? { install } : {}) },
      environment: { ...merged.environment, ...environment },
    };
  }, base);
}

export async function appInfra<M extends Manifest>(options: AppInfraOptions<M>) {
  const { manifest, values, links = [], copyFiles = [], opts, sentry } = options;
  const release = sentry ? await sentryRelease() : undefined;

  const { configInfra } = await import("@ballast-js/config/sst");
  const { databaseMigratorInfra } = await import("@ballast-js/database/sst");

  // The queue comes first: its URL is one of the app's settings
  const jobsInfra = options.jobs
    ? (await import("@ballast-js/jobs/sst")).jobsQueueInfra(options.jobs.name ?? "Jobs", {
        consumerTimeoutMinutes: options.jobs.consumerTimeoutMinutes,
        alarmTopicArn: options.jobs.alarmTopicArn,
        opts,
      })
    : undefined;

  const config = configInfra(manifest, {
    ...(jobsInfra ? { JOBS_QUEUE_URL: jobsInfra.queue.url, JOB_ADAPTER: "sqs" } : {}),
    ...values,
  });

  const environment = {
    ...config.environment,
    ...options.environment,
    ...(sentry
      ? {
          // Read by the Sentry SDKs themselves, which otherwise tag every event with the default environment and no release
          SENTRY_ENVIRONMENT: $app.stage,
          ...(release ? { SENTRY_RELEASE: release } : {}),
        }
      : {}),
  };

  const permissions: Permission[] = [
    ...(options.permissions ?? []),
    ...(options.mail ? [{ actions: ["ses:SendEmail", "ses:SendRawEmail"], resources: ["*"] }] : []),
    // Lets .perform() enqueue from any function
    ...(jobsInfra ? [{ actions: ["sqs:SendMessage"], resources: [jobsInfra.queue.arn] }] : []),
  ];

  // Maps stack frames back to source: injects debug IDs into the bundle, uploads its source maps, and strips the .map
  // files from the deployed zip. Only the web function finalizes the release, so it isn't finalized once per function.
  const sourceMaps = (finalizeRelease: boolean) =>
    sentry
      ? {
          hook: {
            postbuild: async (dir: string) => {
              const { uploadSourceMaps } = await import("@ballast-js/errors/sentry/sourcemaps");
              await uploadSourceMaps(dir, { finalizeRelease });
            },
          },
        }
      : {};

  // What every function that runs app code is given
  const shared = (...extras: (FunctionExtras | undefined)[]) => ({
    ...withExtras(
      {
        link: [...links, ...config.links],
        copyFiles,
        nodejs: { sourcemap: true } as Nodejs,
        environment,
      },
      ...extras,
    ),
    runtime: "nodejs22.x" as const,
    permissions,
    ...sourceMaps(false),
  });

  // With a jobs queue the image variants are made by its consumer, and without one by the web function
  const sharp: FunctionExtras | undefined = options.images ? { nodejs: { install: ["sharp"] } } : undefined;

  const migrator = databaseMigratorInfra(
    { handler: options.migrator.handler, ...shared(options.migrator.function) },
    { migrationsFolder: options.migrator.migrationsFolder, opts },
  );

  // Whatever runs app code must not start before the schema it expects
  const afterMigration = { dependsOn: [migrator.invocation] };

  const sweeps = options.sweeps
    ? (await import("@ballast-js/jobs/sst")).sweepsInfra(options.sweeps.schedules, {
        handlerDir: options.sweeps.handlerDir,
        function: shared(options.sweeps.function),
        opts: { ...opts, ...afterMigration },
      })
    : undefined;

  const jobsConsumer =
    jobsInfra && options.jobs
      ? jobsInfra.subscribe(
          { handler: options.jobs.handler, ...shared(sharp, options.jobs.function) },
          afterMigration,
        )
      : undefined;

  const web = new sst.aws.React(
    options.web.name,
    {
      ...options.web.args,
      // The secrets are linked to the server function alone (see `transform` below), except under `sst dev`, where the
      // dev server is the command this component's links are given to
      link: $dev ? [...links, ...config.links] : links,
      permissions,
      environment: {
        ...environment,
        ...(sentry?.browserDsn !== undefined
          ? {
              VITE_SENTRY_DSN: sentry.browserDsn,
              VITE_SENTRY_ENVIRONMENT: $app.stage,
              ...(release ? { VITE_SENTRY_RELEASE: release } : {}),
            }
          : {}),
        ...options.web.args?.environment,
      },
      transform: {
        server(args: FunctionArgs) {
          // Linked to the server function alone: linking the component would also give them to the build command
          args.link = $resolve([args.link]).apply(([link]) => [...(link ?? []), ...config.links]);
          const existing = Array.isArray(args.copyFiles) ? args.copyFiles : [];
          args.copyFiles = [...existing, ...copyFiles, ...(options.web.copyFiles ?? [])];
          // SST re-bundles the server build, so the maps the Sentry Vite plugin uploads don't match what runs
          const install = jobsInfra ? [] : (sharp?.nodejs?.install ?? []);
          args.nodejs = $resolve([args.nodejs]).apply(([nodejs]) => {
            const existing = nodejs?.install;
            if (install.length && existing && !Array.isArray(existing)) {
              throw new Error("`images` can't add sharp to a web function whose nodejs.install is a record of versions");
            }
            return {
              ...nodejs,
              sourcemap: true,
              ...(install.length ? { install: [...(Array.isArray(existing) ? existing : []), ...install] } : {}),
            };
          });
          if (sentry) args.hook = sourceMaps(true).hook;
          options.web.transformServer?.(args);
        },
      },
    },
    { ...opts, ...afterMigration },
  );

  return { config, environment, permissions, migrator, jobs: jobsInfra, jobsConsumer, sweeps, web };
}
