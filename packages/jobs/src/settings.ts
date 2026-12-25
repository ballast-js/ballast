/** What the `sqsJobs()` plugin's deploy tells the running code */
import { defineConfig, deployed } from "@ballast-js/config";

export const jobsSettings = defineConfig({
  JOBS_QUEUE_URL: deployed().optionalLocally(),
});
