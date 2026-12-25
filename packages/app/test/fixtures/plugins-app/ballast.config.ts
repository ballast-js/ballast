import { images } from "@ballast-js/attachments/plugin";
import { pgDatabase } from "@ballast-js/database/plugin";
import { sentry } from "@ballast-js/errors/sentry/plugin";
import { sesMail } from "@ballast-js/mail/plugin";
import { defineBallast } from "../../../src/config.js";
import { manifest } from "./manifest";

export default defineBallast({
  manifest,
  plugins: [
    pgDatabase({ migrator: true }),
    sesMail(),
    images(),
    sentry({ client: "./sentry.client", server: "./sentry.server", browserDsn: "SENTRY_DSN" }),
  ],
});
