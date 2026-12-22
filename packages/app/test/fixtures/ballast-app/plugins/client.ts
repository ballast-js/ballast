import type { ClientPluginFactory } from "../../../../src/config.js";

const factory: ClientPluginFactory<{ marker: string }> = ({ marker }) => ({
  instrumentations: [(list) => (console.log(marker), list)],
});

export default factory;
