/**
 * What the `jobs()` plugin loads in the web server and in each generated Lambda handler: where there's a queue, it
 * provides the producer that sends to it.
 */
import { provideProducer } from "./defaultProducer.js";
import { sqsProducer } from "./sqs.js";

export default function jobsRuntime() {
  const queueUrl = () => process.env["JOBS_QUEUE_URL"];
  if (queueUrl()) provideProducer(sqsProducer({ queueUrl }));
  // Nothing about the server or the handlers is changed
  return {};
}
