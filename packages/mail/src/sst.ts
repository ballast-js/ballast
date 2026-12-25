import type { SstInfraPluginFactory } from "@ballast-js/core/plugin";

/** The `sesMail()` plugin's transforms for `sstAppInfra` */
const mailInfraPlugin: SstInfraPluginFactory = () => ({
  permissions: [
    (permissions) => [
      ...permissions,
      { actions: ["ses:SendEmail", "ses:SendRawEmail"], resources: ["*"] },
    ],
  ],
});

export default mailInfraPlugin;
