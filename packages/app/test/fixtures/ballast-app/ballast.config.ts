import { defineBallast } from "../../../src/config.js";
import { manifest } from "./manifest";

export default defineBallast({
  manifest,
  plugins: [
    {
      name: "first",
      client: { module: "./plugins/client", args: { marker: "client-marker" } },
      server: { module: "./plugins/server", options: "./server-options" },
      vite: { module: "./plugins/vite", args: { bundle: "from-first" } },
      infra: { module: "./plugins/infra", args: { name: "first" } },
      middleware: { module: "./plugins/middleware", args: { name: "first" } },
    },
    {
      name: "second",
      server: { module: "./plugins/server", args: { name: "second" } },
      vite: { module: "./plugins/vite", args: { bundle: "from-second" } },
      infra: { module: "./plugins/infra", args: { name: "second" } },
      middleware: { module: "./plugins/middleware", args: { name: "second" } },
    },
  ],
});
