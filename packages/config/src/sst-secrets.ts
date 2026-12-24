/** SST's secrets adapter for `loadEnv` */
import { Resource } from "sst";
import { z } from "zod";
import { envSecrets, type SecretsAdapter } from "./env.js";

const linkedSecret = z.object({ value: z.string().min(1) });

/**
 * The secrets SST links. One that isn't linked comes from the environment, as every one does in local development and
 * tests.
 */
export const sstSecrets: SecretsAdapter = {
  read: (name, source) => {
    // `in` answers false outside SST, where reading the property would throw
    const linked = linkedSecret.safeParse(name in Resource ? Reflect.get(Resource, name) : undefined);
    return linked.success ? linked.data.value : envSecrets.read(name, source);
  },
  // In Lambda, a secret that a deploy requires is only missing if the function wasn't given it. Anywhere else, such as
  // an app that also runs in a container, it's as for `envSecrets`.
  onMissing: (names, source) => {
    if (!source.AWS_LAMBDA_FUNCTION_NAME) return envSecrets.onMissing?.(names, source);
    throw new Error(
      `${source.AWS_LAMBDA_FUNCTION_NAME} has no value for ${names.join(", ")}. Link the manifest's secrets to it in sst.config.ts`,
    );
  },
};
