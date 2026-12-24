---
"@ballast-js/jobs": minor
"@ballast-js/core": minor
"@ballast-js/app": minor
---

**Breaking:** the sending side of a queue is now called a producer, to pair with its consumer. Rename `JobAdapter` to
`JobProducer`, `asyncAdapter`, `testAdapter` and `sqsAdapter` to `asyncProducer`, `testProducer` and `sqsProducer`,
`SqsAdapterOptions` to `SqsProducerOptions`, and `createJobQueue`'s `adapter` option to `producer`.

**Breaking:** the `jobs()` plugin now provides the producer, and no longer sets `JOB_ADAPTER`. Remove `JOB_ADAPTER` from
your manifest, `.env` files and test setup, and leave `producer` out of `createJobQueue`. Then import `virtual:ballast/server` in `entry.server.tsx`. Without the plugin, or in functions and scripts of
your own, keep passing `producer`.

A queue backend is now defined: `JobBackend`, a `JobProducer` and a consumer that runs what it sent, which can be given
its messages or be a `JobWorker` that fetches them. `sqsBackend` in `@ballast-js/jobs/sqs` is the SQS one.

A plugin can now declare settings, so `JOBS_QUEUE_URL` can come out of your manifest too, unless your own code reads it.
