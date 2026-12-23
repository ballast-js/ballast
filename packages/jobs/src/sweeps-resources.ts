/**
 * What the `sweeps()` plugin creates in `appInfra`. Published as TypeScript source, like `./sst`, since it uses SST's
 * globals.
 */
import type { InfraResource } from "@ballast-js/core/sst";

import type { SweepsDeployOptions, SweepsPluginOptions } from "./plugin.js";
import { sweepsInfra, type SweepsInfraOptions } from "./sst.js";

const sweepsResource: InfraResource<
  SweepsPluginOptions,
  SweepsDeployOptions,
  $util.Input<string>,
  NonNullable<SweepsInfraOptions["function"]>,
  unknown
> = ({ schedules, handlerDir }, deploy, { opts }) => ({
  // One run of each sweep at a time, as long as none takes longer than its schedule's interval
  maxLambdas: Object.keys(schedules).length,
  create: ({ functionArgs, dependsOn, handler }) => {
    const directory = handlerDir.replace(/^\.\//, "");

    return sweepsInfra(schedules, {
      handlerDir,
      // Each sweep's file is wrapped in a generated one, so that plugins' `lambda` transforms apply to it
      handler: (name) =>
        handler(`sweep-${name}`, {
          imports: [{ names: "{ handler as sweep }", from: `./${directory}/${name}` }],
          expression: "sweep",
        }),
      function: functionArgs("sweep", deploy?.function),
      opts: { ...(opts as object), dependsOn } as SweepsInfraOptions["opts"],
    });
  },
});

export default sweepsResource;
