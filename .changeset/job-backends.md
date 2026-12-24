---
"@ballast-js/jobs": minor
---

**Breaking:** the sending side of a queue is now called a producer, to pair with its consumer. Rename `JobAdapter` to
`JobProducer`, `asyncAdapter`, `testAdapter` and `sqsAdapter` to `asyncProducer`, `testProducer` and `sqsProducer`,
`SqsAdapterOptions` to `SqsProducerOptions`, and `createJobQueue`'s `adapter` option to `producer`.

**Breaking:** the `jobs()` plugin now provides the producer, and no longer sets `JOB_ADAPTER`. Remove `JOB_ADAPTER` from
your manifest, `.env` files and test setup, and leave `producer` out of `createJobQueue`. Keep `JOBS_QUEUE_URL` in the
manifest, and import `virtual:ballast/server` in `entry.server.tsx`. Without the plugin, or in functions and scripts of
your own, keep passing `producer`.

A queue backend is now defined: `JobBackend`, a `JobProducer` and a consumer that runs what it sent, which can be given
its messages or be a `JobWorker` that fetches them. `sqsBackend` in `@ballast-js/jobs/sqs` is the SQS one.
