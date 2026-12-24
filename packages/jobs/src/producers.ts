import type { JobProducer } from "./index.js";

/** Runs the job right away, in-process, without making the caller wait. For local development. */
export function asyncProducer(): JobProducer {
  return {
    async perform({ run, reportError }) {
      // Started on a later microtask, so even a synchronous throw becomes a report rather than a rejection.
      void Promise.resolve().then(run).catch(reportError);
    },
  };
}

/** Does nothing. A test that wants a job's behavior calls `job.handler()`, or swaps in another producer. */
export function testProducer(): JobProducer {
  return { async perform() {} };
}
