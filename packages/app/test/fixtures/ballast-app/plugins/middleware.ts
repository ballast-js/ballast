import type { MiddlewarePluginFactory } from "@ballast-js/core/plugin";

/** Adds a middleware that only says which plugin it's from */
const factory: MiddlewarePluginFactory<{ name: string }> = ({ name }) => ({
  middleware: [(list) => [...list, Object.assign(async () => {}, { from: name })]],
});

export default factory;
