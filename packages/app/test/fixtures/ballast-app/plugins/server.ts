import type { ServerPluginFactory } from "../../../../src/config.js";

const factory: ServerPluginFactory<{ name: string }> = ({ name }) => ({
  handleRequestOptions: [(options) => ({ ...options, streamTimeout: options.streamTimeout + name.length })],
  appServer: [(server) => ({ ...server, names: [...((server as { names?: string[] }).names ?? []), name] })],
});

export default factory;
