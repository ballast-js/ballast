---
"@ballast-js/jobs": patch
---

Define what a queue backend is: `JobBackend`, a `JobAdapter` that sends and a consumer that runs what was sent, which can be
given its messages or be a `JobWorker` that fetches them. `sqsBackend` in `@ballast-js/jobs/sqs` is the SQS one.
