/** The secrets SST links, for `loadEnv` */
import { Resource } from "sst";
import { z } from "zod";
import type { SecretsAdapter } from "./env.js";

const linkedSecret = z.object({ value: z.string().min(1) });

export const sstSecrets: SecretsAdapter = {
  read: (name) => {
    // `in` answers false outside SST, where reading the property would throw
    if (!(name in Resource)) return undefined;
    const linked = linkedSecret.safeParse(Reflect.get(Resource, name));
    return linked.success ? linked.data.value : undefined;
  },
  // In Lambda, a secret that a deploy requires is only missing if the function wasn't given it
  onMissing: (names, source) => {
    if (!source.AWS_LAMBDA_FUNCTION_NAME) return;
    throw new Error(
      `${source.AWS_LAMBDA_FUNCTION_NAME} has no value for ${names.join(", ")}. Link the manifest's secrets to it in sst.config.ts`,
    );
  },
};
