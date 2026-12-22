import { defineConfig, secret, variable } from "@ballast-js/config";

export const manifest = defineConfig({ FIXTURE_SECRET: secret(), FIXTURE_VARIABLE: variable().optional() });
