/** The producer a queue uses when the app gives it none: the `sqsJobs()` plugin's, or one that suits where this runs */
import type { JobProducer } from "./index.js";
import { asyncProducer, testProducer } from "./producers.js";

// Kept on `globalThis`, as a bundler or dev server can load this package more than once
const PROVIDED = Symbol.for("@ballast-js/jobs.producer");
const shared = globalThis as { [PROVIDED]?: JobProducer };

/** Gives every queue a producer to fall back on. Called by `@ballast-js/jobs/sqs-runtime`. */
export function provideProducer(producer: JobProducer | undefined) {
  shared[PROVIDED] = producer;
}

/** What `provideProducer` was last given */
export function providedProducer(): JobProducer | undefined {
  return shared[PROVIDED];
}

export function defaultProducer(): JobProducer {
  const provided = shared[PROVIDED];
  if (provided) return provided;
  // Running jobs in-process here would lose them, as a Lambda freezes once it has answered
  if (process.env["JOBS_QUEUE_URL"] || process.env["AWS_LAMBDA_FUNCTION_NAME"]) {
    throw new Error(
      "Nothing has provided a job producer. In a Ballast app, list the sqsJobs() plugin in ballast.config.ts and " +
        "import virtual:ballast/server in entry.server.tsx. Otherwise, give createJobQueue() a producer.",
    );
  }
  return process.env["NODE_ENV"] === "test" ? testProducer() : asyncProducer();
}
