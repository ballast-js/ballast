# @ballast-js/jobs

Background jobs on one SQS queue: `defineJob`, three adapters (`async`, `test`, `sqs`) and a partial-batch consumer
Lambda. Peer dependencies: `@aws-sdk/client-sqs` and `@aws-lambda-powertools/batch`.

## Set up the queue

```ts
// app/jobs/queue.ts
import { createJobQueue } from "@ballast-js/jobs";

export type JobContext = { db: Db; mailTransport: Mailer };

export const { defineJob, createConsumer } = createJobQueue<JobContext>({
  adapter: () => process.env.JOB_ADAPTER, // "async" locally, "test" in tests, "sqs" deployed
  queueUrl: () => process.env.JOBS_QUEUE_URL,
  context: () => ({ db, mailTransport }),
  onError: (error, { jobName }) => Sentry.captureException(error, { tags: { job: jobName } }),
});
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
import { createConsumer } from "~/jobs/queue";

export const handler = withSentry(createConsumer());
```

`createConsumer()` throws if two jobs share a name. A job it can't find, or a message it can't parse, fails that
record.

## Settings your deploy must have

This package creates no infrastructure. The queue and its consumer need:

- **Partial batch responses** on the event source mapping (`{ batch: { partialResponses: true } }` in SST). Without it,
  Lambda ignores the list of failed records and **failed messages are deleted**.
- A dead-letter queue, with an alarm on it.
- A visibility timeout about six times the consumer's timeout, so a slow job isn't redelivered while still running.
- `sqs:SendMessage` on the queue for whatever enqueues.
