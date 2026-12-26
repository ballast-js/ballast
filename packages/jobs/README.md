# @ballast-js/jobs

Background work: `defineJob` with pluggable queue backends, on SQS or in Postgres, and scheduled sweeps.

| Import | What it is |
| --- | --- |
| `@ballast-js/jobs` | `createJobQueue`, `asyncProducer`, `testProducer`, and the `JobProducer` and `JobBackend` interfaces |
| `@ballast-js/jobs/sweeps` | `createDefineSweep` and the `SweepSchedules` type |
| `@ballast-js/jobs/sqs-worker` | `createSqsWorker`, an SQS consumer for a long-running process, as in [a container](../app/README.md#running-in-a-container) |
| `@ballast-js/jobs/sqs` | `sqsProducer`, `createSqsConsumer` and `sqsBackend`. Needs `@aws-sdk/client-sqs` and `@aws-lambda-powertools/batch` |
| `@ballast-js/jobs/pg-boss` | `pgBossProducer`, `createPgBossWorker`, `installPgBossQueue` and `pgBossBackend`, for [a pg-boss queue](#a-pg-boss-queue). Needs `pg` and `pg-boss` |

## Set up the queue

```ts
// app/jobs/queue.ts
import { createJobQueue } from "@ballast-js/jobs";

export type JobContext = { db: Db; mailTransport: Mailer };

export const jobs = createJobQueue<JobContext>({
  context: () => ({ db, mailTransport }),
  onError: (error, { jobName }) => Sentry.captureException(error, { tags: { job: jobName } }),
});
export const { defineJob } = jobs;
```

### Where jobs go

A queue's producer is what `perform()` hands a job to. In a [Ballast app](#in-a-ballast-app) you don't choose one:

| Where the code runs | What `perform()` does |
| --- | --- |
| Deployed with the `sqsJobs()` plugin | Sends the job to its SQS queue |
| In a container with the [`pgBossJobs()`](#a-pg-boss-queue) plugin | Puts the job in the pg-boss queue |
| Locally | Runs it in-process, without making the caller wait (`asyncProducer()`) |
| In tests (`NODE_ENV=test`) | Nothing (`testProducer()`) |

A deployed function that hasn't been given a producer rejects rather than run the job in-process, where it could be
lost. To choose one yourself, as an app without the plugin has to, pass `producer`:

```ts
import { sqsProducer } from "@ballast-js/jobs/sqs";

const sqs = sqsProducer({ queueUrl: () => env.JOBS_QUEUE_URL });

export const jobs = createJobQueue<JobContext>({
  producer: () => (env.JOBS_QUEUE_URL ? sqs : undefined), // undefined is the default, above
  context,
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

## Queue a job with your writes

A job that `perform()` queues inside a transaction can run before the transaction commits, or for writes that are then
rolled back. Use `queueAfterCommit` instead, which runs a Drizzle transaction on your database and queues what you pass
to `enqueue` only if it commits:

```ts
await jobs.queueAfterCommit(db, async (tx, enqueue) => {
  const [user] = await tx.insert(users).values(data).returning();
  await enqueue(sendWelcomeJob, { userId: user.id });
});
```

It resolves to what your function returns. How strong the guarantee is depends on the queue:

| | [pg-boss](#a-pg-boss-queue) | SQS, and in development |
| --- | --- | --- |
| The transaction rolls back | No job | No job |
| When the job is queued | With your writes, atomically | Right after the commit |
| The process dies, or sending fails, after the commit | Can't lose the job | The writes are saved and the job is lost |

A failure to send after the commit rejects, saying that the transaction committed, so don't retry the whole call. If a
job must never be lost on SQS, have a [sweep](#scheduled-sweeps) find the work that's due from your own tables.

- Pass the database, not a transaction: a transaction is refused, as the commit that counts would be the outer one.
- Don't `enqueue` inside a nested `tx.transaction()` that you might roll back on its own: only pg-boss drops that job.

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

export const SWEEPS = {
  "expire-holds": { every: "5 minutes" },
  "send-digest": { cron: "0 14 * * 1" }, // Mondays at 14:00 UTC
} as const satisfies SweepSchedules;
```

A schedule is one of:

- `{ every: "5 minutes" }`, a whole number of minutes, hours or days. It counts from when the schedule was deployed, not
  from the hour or midnight.
- `{ cron: "0 14 * * 1" }`, the usual five fields (minute, hour, day of the month, month, day of the week from 0 for
  Sunday), in UTC. Numbers, names, `*`, `,`, `-` and `/` work. AWS can't restrict both the day of the month and the day of
  the week, so one of those has to be `*`.

A schedule that can't be used stops the deploy, naming its sweep.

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
const { sstSweepsInfra } = await import("@ballast-js/app/sst");
const { SWEEPS } = await import("./app/handlers/sweeps");
sstSweepsInfra(SWEEPS, {
  handlerDir: "app/handlers",
  function: { runtime: "nodejs22.x", environment, permissions },
  opts: { dependsOn: [migrator.invocation] },
});
```

Adding a sweep is then a handler file and a line in `SWEEPS`. Nothing here stops two runs doing the same work: that is
the handler's job.

## Writing a backend

A backend is a producer and a consumer that go together: a `JobBackend` has a `producer` and a `createConsumer(queue)`.
`sqsBackend({ queueUrl })` is the SQS one, whose halves are also exported alone, as `sqsProducer` and
`createSqsConsumer`.

### The producer

A `JobProducer` is an object with `perform(dispatch)`. The dispatch holds `jobName`, `payload` and `delaySeconds` for
sending to a queue, `run()` for running the job in-process, and `reportError()` for failures after `perform` has
returned. A producer for a queue sends `jobName` and `payload` as JSON, holds the message back for `delaySeconds`, and
rejects if it couldn't send. A queue kept in the app's database can also have `performInTransaction(dispatch,
transaction)`, which `queueAfterCommit` calls in place of `perform`. A producer that only runs jobs in-process, as `asyncProducer()` does, needs no consumer.

### The consumer

`createConsumer(queue)` returns whatever runs the jobs, which depends on how messages arrive:

- A consumer that's **given** messages returns the function its platform calls with them, as `createSqsConsumer` returns
  a Lambda handler.
- A consumer that **fetches** them in a long-running process returns a `JobWorker`, with `start()` and `stop()`.
  `stop()` resolves once the jobs already running have finished.

Either way, it has to:

1. Call `queue.assertUniqueNames()` before taking any message.
2. Call `queue.startBatch()` once for each batch, and pass each message to the function it returns. That builds the
   batch's context, finds the job, and reports and rethrows any failure.
3. Retry a failed message on its own, without running the rest of its batch again.
4. Set aside a message that keeps failing, after a limited number of attempts, somewhere it can be inspected and resent.
5. Remove a message only once its job has succeeded or it's been set aside, so that one in progress when the process
   dies is run again.

A worker's loop, for a queue with `receive`, `delete` and `retry`, is mostly this:

```ts
const runMessage = queue.startBatch();
await Promise.all(
  (await receive()).map(async (message) => {
    try {
      await runMessage(() => JSON.parse(message.body) as JobMessage);
      await remove(message);
    } catch {
      await retry(message); // already reported; `retry` sets it aside after too many attempts
    }
  }),
);
```

[`test/memoryBackend.ts`](test/memoryBackend.ts) is a whole backend of this kind, keeping its queue in memory.

## In a Ballast app

In a [Ballast app](../app/README.md), the `sqsJobs()` plugin does the deploying. `sstAppInfra` creates the queue and its
consumer, and gives every function `JOBS_QUEUE_URL` and permission to send. It writes the consumer's handler too, into
`.ballast/`, so the app only says where its queue is:

```ts
// ballast.config.ts
import { sqsJobs } from "@ballast-js/jobs/plugin";

export default defineBallast({ manifest, plugins: [sqsJobs({ queue: "./app/jobs" })] });
```

The plugin declares `JOBS_QUEUE_URL` itself, so the manifest doesn't have to. Declare it only if your own code reads it,
as `env.JOBS_QUEUE_URL`.

The producer is provided to the web server through `virtual:ballast/server`, which `entry.server.tsx` has to import (with
the `ballast()` Vite plugin), and to each generated Lambda handler. A function or script of your own gets none, so give
its queue a `producer`.

```ts
// app/jobs/index.ts: importing each job module registers it
export * from "./sendWelcome";
export { jobs } from "./queue";
```

The handler has no error reporting of its own. Have the queue's `onError` call your `errors.report`, and add
[Sentry's `lambda` setup](../errors/README.md#sentry-in-a-ballast-app) if you use Sentry:

```ts
export const jobs = createJobQueue<JobContext>({
  // ...
  onError: (error, { jobName }) => errors.report(error, { tags: { job: jobName ?? "unknown" } }),
});
```

What depends on the stage goes to `sstAppInfra`:

```ts
// sst.config.ts, inside run()
const app = await sstAppInfra({
  config, values, web,
  pluginOptions: { jobs: { alarmTopicArn: alerts.arn, function: { memory: "1024 MB" } } },
});
```

A deploy role with less than full access needs [these permissions](../app/README.md#deploy-role-permissions).

`sqsJobs()` also takes `timeoutMinutes` (how long a job may run before it's considered failed, 1 by default) and
`concurrency` (the most jobs each consumer runs at once, 10 by default, and no more on Lambda). They apply to Lambda and
to [a container](../app/README.md#running-in-a-container) alike. The queue's name and the most consumer Lambdas are
AWS's alone, so they go in `sstAppInfra`'s `pluginOptions: { jobs: { name, maximumConsumers } }`. **Changing `name` replaces
the queue**, along with whatever is waiting in it.

A backlog can scale the consumer out until its Lambdas use up your database's connections, as each holds a pool of its
own. `pluginOptions: { jobs: { maximumConsumers: 5 } }` stops it at 5 (AWS takes 2 to 1000).

The `sweeps()` plugin takes the schedules and the directory of [sweep handlers](#scheduled-sweeps). `sstAppInfra` creates
a cron for each, with a generated handler around your file, so Sentry's `lambda` setup wraps it without your file doing
anything:

```ts
// ballast.config.ts
import { sweeps } from "@ballast-js/jobs/plugin";
import { SWEEPS } from "./app/handlers/sweeps";

export default defineBallast({ manifest, plugins: [sweeps({ schedules: SWEEPS, handlerDir: "app/handlers" })] });
```

What every sweep needs beyond the usual goes in `pluginOptions: { sweeps: { function: { ... } } }`.

## A pg-boss queue

An app that runs [in a container](../app/README.md#running-in-a-container) can keep its jobs in its own database instead
of in SQS, using [pg-boss](https://pgboss.io/). List `pgBossJobs()` in place of `sqsJobs()`, and add `pg` and `pg-boss` to
the app's `dependencies`:

```ts
// ballast.config.ts
import { pgBossJobs } from "@ballast-js/jobs/plugin";

export default defineBallast({ manifest, plugins: [pgBossJobs({ queue: "./app/jobs" })] });
```

- **It connects to `DATABASE_URL`.** For TLS settings and the like, `poolConfig` names a module whose default export
  takes the URL and returns the pool's settings, as [`pgDatabase()`](../database/README.md#deploying-the-migrator) takes.
- **The release step creates the queue**, and upgrades pg-boss's tables, in a schema of their own called `pgboss`. They
  aren't part of your Drizzle migrations. The first time, the database user needs permission to create a schema.
- **The web server uses it when `NODE_ENV=production`.** In development, jobs run in-process as usual.
- **The worker checks for jobs every 2 seconds**, so a database that sleeps when idle stays awake.
- **It can't deploy with SST**, as Lambda can't run the worker. `sstAppInfra` refuses it.

A failed job is tried again after a minute, three times in all, and then moved to the `ballast_jobs_dead` queue. Nothing
raises an alarm when that happens: the queue's `onError` hears of each failure. A job waits there for 14 days, after
which pg-boss deletes it. To send them all again, call pg-boss's
[`redrive`](https://pgboss.io/api/queues):

```ts
await boss.redrive("ballast_jobs_dead");
```

`timeoutMinutes` and `concurrency` work as they do for `sqsJobs()`. A job whose worker dies is given to another after about
a minute or two.

[`queueAfterCommit`](#queue-a-job-with-your-writes) queues a job in the same transaction as your writes.

## Deploying with SST

`sstAppInfra` does this for you, as above. An app that declares its own infrastructure can use what it's made of, from
[`@ballast-js/app`](../app/README.md):

```ts
// inside run() in sst.config.ts
const { sstSqsQueueInfra } = await import("@ballast-js/app/sst");
const jobs = sstSqsQueueInfra("Jobs", { alarmTopicArn: alerts.arn });

const environment = { ...shared, JOBS_QUEUE_URL: jobs.queue.url }; // your queue needs a `producer`, as above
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

## Work claims

A unit of work with a side effect that can't be repeated (an email) needs to be claimed before it's acted on, so two
overlapping runs, or a retry, don't do it twice. `processTracked` runs the lifecycle (recover, claim, act, finish) over a
`WorkTracker`, and `createPgWorkClaims` from `@ballast-js/jobs/pg/claims` is a tracker that keeps its progress in a
`work_claims` table, in your own schema:

```ts
import { createPgWorkClaims, pgWorkClaimsTable } from "@ballast-js/jobs/pg/claims";

export const workClaims = pgWorkClaimsTable(); // in your schema, then generate a migration

export const { processClaimed, pruneAndReportWork } = createPgWorkClaims({ db, table: workClaims });

await processClaimed({
  scope: "expire-reminders",
  items: ads,
  keyOf: (ad) => `${ad.id}:${ad.expiresAt.toISOString()}`, // what makes it "this time"
  act: (ad) => sendReminder(ad),
  now,
  leaseMs: 30 * 60_000, // retried if a run dies; null for at most once
});
```

An item another run holds, or has finished, is skipped. If `act` throws, the claim is given up so the next run retries it,
and every failure is reported together in an `AggregateError`. `keepWhenDone: false` makes it a lock instead of a record.
Run `pruneAndReportWork` daily, in a sweep:

```ts
export const handler = defineSweep("prune-work-claims", (now) => pruneAndReportWork(now, { errors }));
```

It deletes the claims completed more than 90 days ago (`retentionMs`), so a key mustn't come due again later than that,
and reports the units taken 5 times or more without completing (`stuckAttempts`), whose runs keep dying. To do either
differently, `pruneCompletedWork(olderThan)` and `findStuckWork(minAttempts)` are there too.

Needs `drizzle-orm` and a Postgres database.

**On SQLite**, through [libSQL](../database/README.md#sqlite-with-libsql), import `createLibsqlWorkClaims` and
`libsqlWorkClaimsTable` from `@ballast-js/jobs/libsql/claims` instead. Everything else is the same.


## Testing

`@ballast-js/jobs/testing` is for Vitest tests. A tracker of your own has to pass what every `WorkTracker` does:

```ts
import { describeWorkTrackerContract } from "@ballast-js/jobs/testing";

describeWorkTrackerContract("reminderTracker", {
  exclusive: true,
  now,
  seed: async (count) => {}, // create that many due units, and nothing else
  tracker: () => reminderTracker(db),
  idOf: (unit) => String(unit.id),
  finish: async (unit) => {}, // write what a real act would, if that's how the tracker knows it's done
});
```

`runJobInline(job, context)` makes `job.perform()` run the handler and wait for it, for testing code that queues a job.

Under test, `perform()` otherwise does nothing. To check what was queued, make a `testQueue()` in a Vitest setup file (or
at the top of one test file):

```ts
import { testQueue } from "@ballast-js/jobs/testing";

export const queue = testQueue();
beforeEach(queue.reset);
```

```ts
await signUp(email);
expect(queue.queued).toEqual([{ jobName: "sendWelcome", payload: { email } }]);
```

- `queued` holds what `perform()` and `queueAfterCommit()` sent, oldest first, with each payload as it comes out of JSON.
- `queue.failNext(error)` makes the next job queued reject, to test what the caller does when the queue is down.
- A job under `runJobInline()` runs instead of being queued, so it isn't in `queued`.
- A queue with a `producer` of its own keeps using that.

For another producer while one function runs, such as one that runs the jobs, use `withJobProducer(producer, fn)`:

```ts
await withJobProducer(asyncProducer(), () => signUp(email));
```
