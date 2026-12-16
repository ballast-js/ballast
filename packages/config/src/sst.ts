/**
 * The SST half of a manifest: its secrets, what to link, and the environment variables.
 *
 * Published as TypeScript source, not compiled: `sst` and `$util` are globals that SST generates inside each app, so
 * only the app can type-check this file. Import it dynamically inside `run()` in `sst.config.ts`:
 *
 * ```ts
 * const { configInfra } = await import("@ballast-js/config/sst");
 * const { manifest } = await import("./app/config/manifest");
 * ```
 */
import type { Manifest, Setting } from "./index";

/** The settings `sst.config.ts` may give values for: everything that isn't a secret */
export type DeployValues<M extends Manifest> = {
  [Name in keyof M as M[Name] extends Setting<"secret">
    ? never
    : Name]?: $util.Input<string>;
};

/**
 * Creates an `sst.Secret` for each secret in the manifest, named after it, so values already set with `sst secret set`
 * carry over. Give a function `links` and `environment`; give one that needs less, `secrets.NAME` on its own.
 */
export function configInfra<M extends Manifest>(
  manifest: M,
  values: DeployValues<M>,
) {
  const given = new Map<string, $util.Input<string> | undefined>(
    Object.entries(values),
  );
  const secrets: Record<string, sst.Secret> = {};
  const environment: Record<string, $util.Input<string>> = {};

  for (const [name, { kind, mayBeUnsetAtDeploy }] of Object.entries(manifest)) {
    if (kind === "secret") {
      // With no placeholder, SST refuses to deploy until the secret is set
      secrets[name] = new sst.Secret(
        name,
        mayBeUnsetAtDeploy ? "" : undefined,
      );
      continue;
    }
    const value = given.get(name);
    if (value !== undefined) {
      environment[name] = value;
    } else if (kind === "deployed" && !mayBeUnsetAtDeploy) {
      throw new Error(`sst.config.ts gives no value for ${name}`);
    }
  }

  return { secrets, links: Object.values(secrets), environment };
}
