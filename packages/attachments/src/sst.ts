import type { InfraPluginFactory } from "@ballast-js/core/plugin";

/** The `images()` plugin's transforms for `appInfra` */
const imagesInfraPlugin: InfraPluginFactory = () => ({
  install: [
    // With a jobs queue the variants are made by its consumer, and without one by the web function
    (packages, { role, jobs }) =>
      role === (jobs ? "jobsConsumer" : "web")
        ? [...packages, "sharp"]
        : packages,
  ],
});

export default imagesInfraPlugin;
