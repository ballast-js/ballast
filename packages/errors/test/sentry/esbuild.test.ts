import { describe, expect, it, vi } from "vitest";

import { forSst, type EsbuildPlugin, type SstPluginBuild } from "../../src/sentry/esbuild";

type Callback = (args: { path: string; namespace?: string }) => unknown;

/** The callbacks as SST is given them, after `plugin` has been adapted */
function adapted(plugin: EsbuildPlugin) {
  const registered: { kind: string; filter: RegExp; callback: Callback }[] = [];
  const build: SstPluginBuild = {
    onResolve: ({ filter }, callback) => registered.push({ kind: "resolve", filter, callback: callback as Callback }),
    onLoad: ({ filter }, callback) => registered.push({ kind: "load", filter, callback: callback as Callback }),
  };
  forSst(plugin).setup(build);
  return registered;
}

const loading = (callback: Callback): EsbuildPlugin => ({
  name: "p",
  setup: (build) => {
    build.onStart(() => {});
    build.onLoad({ filter: /\.js$/ }, callback);
  },
});

describe("an esbuild plugin adapted for SST", () => {
  it("asks SST for every file, since SST tests the filter against the wrong value, and filters for itself", async () => {
    const callback = vi.fn(() => ({ contents: "code", loader: "default" }));
    const [load] = adapted(loading(callback));
    expect(load!.filter.test(undefined as unknown as string)).toBe(true);

    expect(await load!.callback({ path: "/a.css" })).toBeUndefined();
    expect(await load!.callback({ path: "/a.js", namespace: "virtual" })).toBeUndefined();
    expect(callback).not.toHaveBeenCalled();
  });

  it("gives SST a loader it knows, and the contents as text", async () => {
    const [load] = adapted(loading(() => ({ contents: new TextEncoder().encode("code"), loader: "default" })));
    expect(await load!.callback({ path: "/a.js", namespace: "file" })).toEqual({ contents: "code", loader: "js" });
  });

  it("leaves a file as it was if the plugin throws, as SST would wait for it forever", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const [load] = adapted(
      loading(() => {
        throw new Error("no");
      }),
    );
    expect(await load!.callback({ path: "/a.js" })).toBeUndefined();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
