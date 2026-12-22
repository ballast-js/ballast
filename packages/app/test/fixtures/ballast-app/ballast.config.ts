import { defineBallast } from "../../../src/config.js";

export default defineBallast({
  manifest: {},
  plugins: [
    {
      name: "first",
      client: { module: "./plugins/client", args: { marker: "client-marker" } },
      server: { module: "./plugins/server", options: "./server-options" },
      vite: { module: "./plugins/vite", args: { bundle: "from-first" } },
    },
    {
      name: "second",
      server: { module: "./plugins/server", args: { name: "second" } },
      vite: { module: "./plugins/vite", args: { bundle: "from-second" } },
    },
  ],
});
