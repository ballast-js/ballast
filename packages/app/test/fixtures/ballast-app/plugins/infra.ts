import type { InfraPluginFactory } from "../../../../src/config.js";

const factory: InfraPluginFactory<{ name: string }> = ({ name }) => ({
  environment: [
    (env, { stage }) => ({ ...env, ORDER: env["ORDER"] ? `${env["ORDER"]},${name}` : name, STAGE: stage }),
  ],
  function: [
    (fn) => ({
      ...fn,
      hook: { postbuild: async (dir: string) => (await import("../record.js")).record(dir) },
    }),
  ],
});

export default factory;
