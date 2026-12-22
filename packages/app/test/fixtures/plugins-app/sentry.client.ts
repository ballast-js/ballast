import * as Sentry from "@sentry/react-router";

export default { sdk: Sentry, env: {}, init: { release: "sentry-client-marker" } };
