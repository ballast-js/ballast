/** Loading a manifest's values in the running app */
import { Resource } from "sst";
import { z } from "zod";
import { parseEnv, type Env, type Manifest } from "./index.js";

const linkedSecret = z.object({ value: z.string().min(1) });

/**
 * The app's validated settings. A secret that SST linked wins; everything else, and every secret when nothing is linked
 * (local development, tests), comes from `source`.
 */
export function loadEnv<M extends Manifest>(
  manifest: M,
  source: Record<string, string | undefined> = process.env,
): Env<M> {
  const values = { ...source };
  for (const [name, { kind }] of Object.entries(manifest)) {
    // `in` answers false outside SST, where reading the property would throw
    if (kind !== "secret" || !(name in Resource)) continue;
    const linked = linkedSecret.safeParse(Reflect.get(Resource, name));
    if (linked.success) values[name] = linked.data.value;
  }

  // In Lambda, a secret that a deploy requires is only missing if the function wasn't given it. One that's optional
  // locally would otherwise be silently undefined.
  if (source.AWS_LAMBDA_FUNCTION_NAME) {
    const missing = Object.entries(manifest)
      .filter(([name, { kind, mayBeUnsetAtDeploy }]) => kind === "secret" && !mayBeUnsetAtDeploy && !values[name])
      .map(([name]) => name);
    if (missing.length > 0) {
      throw new Error(
        `${source.AWS_LAMBDA_FUNCTION_NAME} has no value for ${missing.join(", ")}. Link the manifest's secrets to it in sst.config.ts`,
      );
    }
  }
  return parseEnv(manifest, values);
}
