/**
 * What the `sqsJobs()` plugin loads in the web server and in each generated Lambda handler: where there's a queue, it
 * provides the producer that sends to it.
 */
import { parseEnv } from "@ballast-js/config";
import { provideProducer } from "./defaultProducer.js";
import { jobsSettings } from "./settings.js";
import { sqsProducer } from "./sqs.js";

export default function sqsJobsRuntime() {
  const { JOBS_QUEUE_URL } = parseEnv(jobsSettings, process.env);
  if (JOBS_QUEUE_URL) provideProducer(sqsProducer({ queueUrl: () => JOBS_QUEUE_URL }));
  // Nothing about the server or the handlers is changed
  return {};
}
