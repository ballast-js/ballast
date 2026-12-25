import { defineBallast } from "@ballast-js/core/plugin";
import { defineConfig, secret } from "@ballast-js/config";
import { libsqlDatabase } from "@ballast-js/database/plugin";
import { sqsJobs } from "@ballast-js/jobs/plugin";

export default defineBallast({
  manifest: defineConfig({ DATABASE_URL: secret() }),
  plugins: [libsqlDatabase({ migrator: true }), sqsJobs({ queue: "./app/jobs" })],
});
