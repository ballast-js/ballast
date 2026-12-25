import { defineBallast } from "@ballast-js/core/plugin";
import { defineConfig, secret } from "@ballast-js/config";
import { pgDatabase } from "@ballast-js/database/plugin";
import { jobs, sweeps } from "@ballast-js/jobs/plugin";

export default defineBallast({
  manifest: defineConfig({ DATABASE_URL: secret() }),
  plugins: [
    pgDatabase({ migrator: true }),
    jobs({ queue: "./app/jobs" }),
    sweeps({ schedules: { tidy: { every: "1 day" } }, handlerDir: "app/handlers" }),
  ],
});
