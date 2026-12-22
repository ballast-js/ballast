import type { InfraPluginFactory } from "@ballast-js/core/plugin";

/** The `mail()` plugin's transforms for `appInfra` */
const mailInfraPlugin: InfraPluginFactory = () => ({
  permissions: [
    (permissions) => [
      ...permissions,
      { actions: ["ses:SendEmail", "ses:SendRawEmail"], resources: ["*"] },
    ],
  ],
});

export default mailInfraPlugin;
