/** Loading a manifest's values in the running app */
import { parseEnv, type Env, type Manifest } from "./index.js";

/** Somewhere secrets come from besides the environment, such as SST's links (`sstSecrets` from `./sst-secrets`) */
export type SecretsAdapter = {
  /** The secret's value, or nothing if this has none */
  read: (name: string) => string | undefined;
  /**
   * Called when secrets a deploy requires have no value from here or the environment, so that it can throw an error
   * saying how to provide them
   */
  onMissing?: (names: string[], source: Record<string, string | undefined>) => void;
};

export type LoadEnvOptions = {
  /**
   * Where secrets come from, or `null` to read them from `source` like everything else. Required, so that leaving out an
   * app's adapter isn't silent.
   */
  secrets: SecretsAdapter | null;
  /** The environment to read. Defaults to `process.env`. */
  source?: Record<string, string | undefined>;
};

/** The app's validated settings. A secret the adapter has a value for wins; everything else comes from `source`. */
export function loadEnv<M extends Manifest>(
  manifest: M,
  { secrets, source = process.env }: LoadEnvOptions,
): Env<M> {
  const values = { ...source };
  if (secrets) {
    for (const [name, { kind }] of Object.entries(manifest)) {
      if (kind !== "secret") continue;
      const value = secrets.read(name);
      if (value) values[name] = value;
    }

    // One that's optional locally would otherwise be silently undefined in a deploy that lacks it
    const missing = Object.entries(manifest)
      .filter(([name, { kind, mayBeUnsetAtDeploy }]) => kind === "secret" && !mayBeUnsetAtDeploy && !values[name])
      .map(([name]) => name);
    if (missing.length > 0) secrets.onMissing?.(missing, source);
  }
  return parseEnv(manifest, values);
}
