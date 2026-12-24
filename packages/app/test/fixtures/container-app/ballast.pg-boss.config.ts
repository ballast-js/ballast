import { defineBallast } from "@ballast-js/core/plugin";
import { defineConfig, secret } from "@ballast-js/config";
import { database } from "@ballast-js/database/plugin";
import { pgBossJobs } from "@ballast-js/jobs/plugin";

export default defineBallast({
  manifest: defineConfig({ DATABASE_URL: secret() }),
  plugins: [database({ migrator: true }), pgBossJobs({ queue: "./app/jobs" })],
});
