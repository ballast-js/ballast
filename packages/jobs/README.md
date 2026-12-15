# @ballast-js/jobs

Background work: `defineJob` with pluggable queue adapters and an SQS consumer Lambda, and scheduled sweeps.

| Import | What it is |
| --- | --- |
| `@ballast-js/jobs` | `createJobQueue`, `asyncAdapter`, `testAdapter` and the `JobAdapter` interface |
| `@ballast-js/jobs/sweeps` | `createDefineSweep` and the `SweepSchedules` type |
| `@ballast-js/jobs/sst` | For `sst.config.ts`: `jobsQueueInfra` (queue, dead-letter queue, alarm, consumer) and `sweepsInfra` |
| `@ballast-js/jobs/sqs` | `sqsAdapter` and `createSqsConsumer`. Needs `@aws-sdk/client-sqs` and `@aws-lambda-powertools/batch` |

## Set up the queue

```ts
// app/jobs/queue.ts
import { asyncAdapter, createJobQueue, testAdapter } from "@ballast-js/jobs";
import { sqsAdapter } from "@ballast-js/jobs/sqs";

export type JobContext = { db: Db; mailTransport: Mailer };

const adapters = {
  async: asyncAdapter(), // local development
  test: testAdapter(),
  sqs: sqsAdapter({ queueUrl: () => env.JOBS_QUEUE_URL }), // deployed
};

export const jobs = createJobQueue<JobContext>({
  adapter: () => adapters[env.JOB_ADAPTER],
  context: () => ({ db, mailTransport }),
  onError: (error, { jobName }) => Sentry.captureException(error, { tags: { job: jobName } }),
});
export const { defineJob } = jobs;
```

## Define and run a job

```ts
export const sendWelcomeJob = defineJob<{ userId: string }>({
  name: "sendWelcome",
  async handler({ userId }, { db, mailTransport }) {
    // Read what you need from the database: the payload may be stale.
  },
});

await sendWelcomeJob.perform({ userId });
```

Delivery is at-least-once, so a handler must tolerate running twice. Payloads travel as JSON and are not validated.

## The consumer

```ts
// app/handlers/jobs.ts
import "~/jobs"; // imports every job module, which registers it
import { createSqsConsumer } from "@ballast-js/jobs/sqs";
import { jobs } from "~/jobs/queue";

export const handler = withSentry(createSqsConsumer(jobs));
```

`createSqsConsumer()` throws if two jobs share a name. A job it can't find, or a message it can't parse, fails that
record.

## Scheduled sweeps

A sweep runs on a timer and acts on whatever has come due. It can run twice, overlap itself or be skipped, so compute
from current state rather than from when it last ran.

```ts
// app/handlers/sweeps.ts: imports nothing but types, because sst.config.ts loads it
import type { SweepSchedules } from "@ballast-js/jobs/sweeps";

export const SWEEPS = { "expire-holds": "rate(5 minutes)" } as const satisfies SweepSchedules;
```

```ts
// app/handlers/defineSweep.ts
import { createDefineSweep } from "@ballast-js/jobs/sweeps";

export const defineSweep = createDefineSweep<keyof typeof SWEEPS>({
  onError: async (error) => {
    Sentry.captureException(error);
    await Sentry.flush(2000); // before the Lambda freezes
  },
});
```

```ts
// app/handlers/expire-holds.ts, named after its sweep
export const handler = defineSweep("expire-holds", async (now) => ({ expired: await expireHolds(now) }));
```

```ts
// inside run() in sst.config.ts
const { sweepsInfra } = await import("@ballast-js/jobs/sst");
const { SWEEPS } = await import("./app/handlers/sweeps");
sweepsInfra(SWEEPS, {
  handlerDir: "app/handlers",
  function: { runtime: "nodejs22.x", environment, permissions },
  opts: { dependsOn: [migrator.invocation] },
});
```

Adding a sweep is then a handler file and a line in `SWEEPS`. Nothing here stops two runs doing the same work: that is
the handler's job.

## Writing an adapter

An adapter is an object with `perform(dispatch)`. The dispatch holds `jobName`, `payload` and `delaySeconds` for
sending to a queue, `run()` for running the job in-process, and `reportError()` for failures after `perform` has
returned. A queue's consumer calls `jobs.assertUniqueNames()` once, then `jobs.startBatch()` for each batch.

## Deploying with SST

```ts
// inside run() in sst.config.ts
const { jobsQueueInfra } = await import("@ballast-js/jobs/sst");
const jobs = jobsQueueInfra("Jobs", { alarmTopicArn: alerts.arn });

const environment = { ...shared, JOB_ADAPTER: "sqs", JOBS_QUEUE_URL: jobs.queue.url };
jobs.subscribe({ handler: "app/handlers/jobs.handler", runtime: "nodejs22.x", environment, permissions });
```

If the consumer's code needs a migrated schema, pass `{ dependsOn: [migrator.invocation] }` as `subscribe`'s second
argument.

It sets partial batch responses, a dead-letter queue and a visibility timeout six times `consumerTimeoutMinutes`
(default 1). Everything else about the consumer is yours to pass. Whatever enqueues still needs `sqs:SendMessage` on
the queue, and so does the role your CI deploys with need permission to manage these resources.

## Settings your deploy must have without SST

The queue and its consumer need:
- **Partial batch responses** on the event source mapping (`{ batch: { partialResponses: true } }` in SST). Without it,
  Lambda ignores the list of failed records and **failed messages are deleted**.
- A dead-letter queue, with an alarm on it.
- A visibility timeout about six times the consumer's timeout, so a slow job isn't redelivered while still running.
- `sqs:SendMessage` on the queue for whatever enqueues.
