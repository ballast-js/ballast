/**
 * What the `jobs()` plugin creates in `appInfra`. Published as TypeScript source, like `./sst`, since it uses SST's
 * globals.
 */
import type { InfraResource } from "@ballast-js/core/sst";

import type { JobsDeployOptions, JobsPluginOptions } from "./plugin.js";
import { jobsQueueInfra, type JobsQueueInfraOptions } from "./sst.js";

type Queue = ReturnType<typeof jobsQueueInfra>;

const jobsResource: InfraResource<
  JobsPluginOptions,
  JobsDeployOptions,
  $util.Input<string>,
  Omit<Parameters<Queue["subscribe"]>[0], "handler">,
  unknown
> = (
  { queue, name = "Jobs", consumerTimeoutMinutes, maximumConcurrency },
  deploy,
  { opts },
) => {
  const jobs = jobsQueueInfra(name, {
    consumerTimeoutMinutes,
    maximumConcurrency,
    alarmTopicArn: deploy?.alarmTopicArn as JobsQueueInfraOptions["alarmTopicArn"],
    opts: opts as JobsQueueInfraOptions["opts"],
  });

  return {
    settings: { JOBS_QUEUE_URL: jobs.queue.url, JOB_ADAPTER: "sqs" },
    // Lets .perform() enqueue from any function
    permissions: [{ actions: ["sqs:SendMessage"], resources: [jobs.queue.arn] }],
    runsJobs: true,
    maxLambdas: maximumConcurrency ?? Infinity,
    create: ({ functionArgs, dependsOn, handler, jobModules }) => ({
      ...jobs,
      consumer: jobs.subscribe(
        {
          handler: handler("jobs", {
            imports: [
              { names: "{ createSqsConsumer }", from: "@ballast-js/jobs/sqs" },
              { names: "{ jobs }", from: queue },
              ...jobModules.map((from) => ({ from })),
            ],
            expression: "createSqsConsumer(jobs)",
          }),
          ...functionArgs("jobsConsumer", deploy?.function),
        },
        { dependsOn } as Parameters<Queue["subscribe"]>[1],
      ),
    }),
  };
};

export default jobsResource;
