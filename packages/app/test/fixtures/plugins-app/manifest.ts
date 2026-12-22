import { defineConfig, deployed } from "@ballast-js/config";

export const manifest = defineConfig({ SENTRY_DSN: deployed() });
