/** How SST on AWS provides what plugins need. `appInfra` calls what's returned here at the point it says. */
import type { HandlerSource, Need } from "@ballast-js/core/needs";
import type { InfraInstallContext, InfraPermission } from "@ballast-js/core/sst";

import { jobsQueueInfra, sweepsInfra, type JobsQueueInfraOptions, type SweepsInfraOptions } from "./jobsInfra.js";
import { databaseMigratorInfra, type DatabaseMigratorArgs, type DatabaseMigratorInfraOptions } from "./migrator.js";

/** What a need's infrastructure is given to create whatever runs app code */
export type ProvidingApp = {
  /** The args every function gets (environment, links, permissions and so on), with `extras` added */
  functionArgs: (role: InfraInstallContext["role"], extras?: object) => object;
  /** What whatever runs app code has to wait for. Empty in `prepare`, which is where it comes from. */
  dependsOn: unknown[];
  /** Every plugin's `jobModules`, for the queue's consumer to import */
  jobModules: string[];
  /** Writes a handler file, wrapped by the plugins' `lambda` transforms, and gives the function's `handler` for it */
  handler: (name: string, source: HandlerSource) => string;
};

export type Provided = {
  /** Values for the app's settings */
  settings?: Record<string, $util.Input<string>>;
  /** Added to every function's permissions */
  permissions?: InfraPermission<$util.Input<string>>[];
  /** It creates a function that runs the app's background jobs */
  runsJobs?: boolean;
  /**
   * The most Lambdas of its own that can run at once, each holding database connections, or `Infinity` when nothing
   * limits them. A connection budget for the web function leaves room for them.
   */
  maxLambdas?: number;
  /** What has to exist before any app code runs */
  prepare?: (app: ProvidingApp) => { waitFor: unknown[]; created: unknown };
  /** What runs app code */
  create?: (app: ProvidingApp) => unknown;
};

type DeployOptions = {
  function?: Record<string, unknown>;
  alarmTopicArn?: unknown;
  /** For a queue consumer */
  name?: string;
  maximumConsumers?: number;
};

/** `deploy` is what the app passed in `pluginOptions` for the plugin that has the need */
export function provide(
  plugin: string,
  need: Exclude<Need, { kind: "nativePackage" | "lock" }>,
  deploy: DeployOptions | undefined,
  opts: unknown,
): Provided {
  switch (need.kind) {
    case "releaseTask":
      return {
        prepare: ({ functionArgs, handler }) => {
          const migrator = databaseMigratorInfra(
            {
              handler: handler(need.handlerFile, need.lambda),
              ...(functionArgs("migrator", deploy?.function) as Omit<DatabaseMigratorArgs, "handler">),
            },
            { name: need.name, migrationsFolder: need.directory, opts: opts as DatabaseMigratorInfraOptions["opts"] },
          );
          return { waitFor: [migrator.invocation], created: migrator };
        },
      };

    case "queueConsumer": {
      const { lambda, urlSetting } = need;
      if (!lambda || !urlSetting) {
        throw new Error(
          `${plugin}()'s queue only runs in a container, as Lambda can't run a worker: use jobs() to deploy with SST`,
        );
      }
      // Changing the default would replace every deployed queue
      const jobs = jobsQueueInfra(deploy?.name ?? "Jobs", {
        consumerTimeoutMinutes: need.timeoutMinutes,
        batchSize: need.concurrency,
        maximumConcurrency: deploy?.maximumConsumers,
        alarmTopicArn: deploy?.alarmTopicArn as JobsQueueInfraOptions["alarmTopicArn"],
        opts: opts as JobsQueueInfraOptions["opts"],
      });
      return {
        settings: { [urlSetting]: jobs.queue.url },
        // Lets every function put jobs on the queue
        permissions: [{ actions: ["sqs:SendMessage"], resources: [jobs.queue.arn] }],
        runsJobs: true,
        maxLambdas: deploy?.maximumConsumers ?? Infinity,
        create: ({ functionArgs, dependsOn, handler, jobModules }) => ({
          ...jobs,
          consumer: jobs.subscribe(
            {
              handler: handler(need.handlerFile, {
                ...lambda,
                imports: [...lambda.imports, ...jobModules.map((from) => ({ from }))],
              }),
              ...(functionArgs("jobsConsumer", deploy?.function) as object),
            },
            { dependsOn } as Parameters<typeof jobs.subscribe>[1],
          ),
        }),
      };
    }

    case "schedules":
      return {
        // One run of each at a time, as long as none takes longer than its schedule's interval
        maxLambdas: Object.keys(need.schedules).length,
        create: ({ functionArgs, dependsOn, handler }) => {
          const directory = need.handlerDir.replace(/^\.\//, "");
          return sweepsInfra(need.schedules, {
            handlerDir: need.handlerDir,
            // Each file is wrapped in a generated one, so that plugins' `lambda` transforms apply to it
            handler: (name) =>
              handler(`sweep-${name}`, {
                imports: [{ names: "{ handler as sweep }", from: `./${directory}/${name}` }],
                expression: "sweep",
              }),
            function: functionArgs("sweep", deploy?.function) as SweepsInfraOptions["function"],
            opts: { ...(opts as object), dependsOn } as SweepsInfraOptions["opts"],
          });
        },
      };

    default: {
      // A plugin from another version, perhaps, as SST doesn't type-check the config
      const { kind } = need as { kind: string };
      throw new Error(`${plugin}() needs "${kind}", which appInfra can't provide`);
    }
  }
}
