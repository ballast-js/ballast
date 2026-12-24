/** `loadEnv` for a React Router app that prerenders pages */
import { loadEnv as loadRuntimeEnv, type LoadEnvOptions } from "./env.js";
import type { Env, Manifest } from "./index.js";

const STAND_IN = "not-given-to-the-build";

/**
 * `loadEnv` from `./env`, except while React Router is prerendering. It prerenders by running the server build, during a
 * build that shouldn't be given the secrets, so each required secret with no value gets a stand-in.
 *
 * **Nothing prerendered may read a secret.** Nothing checks this: a page that does is built from a stand-in, or from
 * nothing for an optional secret. Render such a page on request instead.
 */
export function loadEnv<M extends Manifest>(
  manifest: M,
  { secrets, source = process.env }: LoadEnvOptions = {},
): Env<M> {
  // Set by React Router while it prerenders, and only then
  if (source.IS_RR_BUILD_REQUEST !== "yes") return loadRuntimeEnv(manifest, { secrets, source });

  const standIns = Object.fromEntries(
    Object.entries(manifest)
      .filter(
        ([name, { kind, schema }]) => kind === "secret" && !source[name] && !schema.safeParse(undefined).success,
      )
      .map(([name]) => [name, STAND_IN]),
  );
  return loadRuntimeEnv(manifest, { secrets, source: { ...source, ...standIns } });
}
