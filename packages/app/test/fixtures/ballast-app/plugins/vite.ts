import type { VitePluginFactory } from "../../../../src/config.js";

const factory: VitePluginFactory<{ bundle: string }> = ({ bundle }) => ({
  bundle: [(list) => [...list, bundle]],
});

export default factory;
