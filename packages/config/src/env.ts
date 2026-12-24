/** Loading a manifest's values in the running app */
import { parseEnv, type Env, type Manifest } from "./index.js";

/** Where an app's secrets come from */
export type SecretsAdapter = {
  /** The secret's value, or nothing if this has none. `source` is the environment `loadEnv` is reading. */
  read: (name: string, source: Record<string, string | undefined>) => string | undefined;
  /**
   * Called when secrets a deploy requires have no value, so that it can throw an error saying how to provide them
   */
  onMissing?: (names: string[], source: Record<string, string | undefined>) => void;
};

/**
 * Secrets read from the environment, under their own names. With `NODE_ENV=production`, as in a container, the ones a
 * deploy requires have to be there, including those marked `optionalLocally`.
 */
export const envSecrets: SecretsAdapter = {
  read: (name, source) => source[name],
  onMissing: (names, source) => {
    if (source["NODE_ENV"] !== "production") return;
    throw new Error(`No value for ${names.join(", ")}, which a production app requires. Set it in the environment`);
  },
};

export type LoadEnvOptions = {
  /**
   * Where secrets come from, such as `envSecrets`, or `null` for an app with none. Required, so that leaving out an app's
   * adapter isn't silent.
   */
  secrets: SecretsAdapter | null;
  /** The environment to read. Defaults to `process.env`. */
  source?: Record<string, string | undefined>;
};

/**
 * The app's validated settings. Secrets come from the adapter, and nowhere else: one it has no value for is unset.
 * Everything else comes from `source`.
 */
export function loadEnv<M extends Manifest>(
  manifest: M,
  { secrets, source = process.env }: LoadEnvOptions,
): Env<M> {
  const values = { ...source };
  for (const [name, { kind }] of Object.entries(manifest)) {
    if (kind === "secret") values[name] = secrets?.read(name, source);
  }

  // One that's optional locally would otherwise be silently undefined in a deploy that lacks it
  if (secrets?.onMissing) {
    const missing = Object.entries(manifest)
      .filter(([name, { kind, mayBeUnsetAtDeploy }]) => kind === "secret" && !mayBeUnsetAtDeploy && !values[name])
      .map(([name]) => name);
    if (missing.length > 0) secrets.onMissing(missing, source);
  }
  return parseEnv(manifest, values);
}
