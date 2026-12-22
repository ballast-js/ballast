import { database } from "@ballast-js/database/plugin";
import { sentry } from "@ballast-js/errors/sentry/plugin";
import { defineBallast } from "../../../src/config.js";
import { manifest } from "./manifest";

export default defineBallast({
  manifest,
  plugins: [
    database(),
    sentry({ client: "./sentry.client", server: "./sentry.server", browserDsn: "SENTRY_DSN" }),
  ],
});
