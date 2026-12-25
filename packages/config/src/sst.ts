/**
 * The SST half of a manifest: its secrets, what to link, and the environment variables.
 *
 * Published as TypeScript source, not compiled: `sst` and `$util` are globals that SST generates inside each app, so
 * only the app can type-check this file. Import it dynamically inside `run()` in `sst.config.ts`:
 *
 * ```ts
 * const { sstConfigInfra } = await import("@ballast-js/config/sst");
 * const { manifest } = await import("./app/config/manifest");
 * ```
 */
import type { z } from "zod";
import type { Manifest } from "./index";

/**
 * The settings `sst.config.ts` may give values for. A secret given one takes its value from there (an SSM parameter,
 * say) instead of from `sst secret set`.
 *
 * A value written out in `sst.config.ts` has to be one its setting's schema accepts, such as a member of a `z.enum`.
 * An SST output isn't known until deploy time, so any string output is taken, and checked when the app runs.
 */
export type SstDeployValues<M extends Manifest> = {
  [Name in keyof M]?:
    | $util.Input<string & z.input<M[Name]["schema"]>>
    | $util.Output<string>
    | Promise<string>;
};

/** A secret as it's linked: either SST's own, or a value from elsewhere that the app reads the same way */
export type SstLinkedSecret = sst.Secret | sst.Linkable<{ value: $util.Output<string> }>;

/**
 * Creates something to link for each secret in the manifest, named after it: an `sst.Secret`, so values already set with
 * `sst secret set` carry over, or an `sst.Linkable` when `values` gives the secret's value. Give a function `links` and
 * `environment`; give one that needs less, `secrets.NAME` on its own.
 */
export function sstConfigInfra<M extends Manifest>(
  manifest: M,
  values: SstDeployValues<M>,
) {
  const given = new Map<string, $util.Input<string> | undefined>(
    Object.entries(values),
  );
  const secrets: Record<string, SstLinkedSecret> = {};
  const environment: Record<string, $util.Input<string>> = {};

  for (const [name, { kind, mayBeUnsetAtDeploy }] of Object.entries(manifest)) {
    const value = given.get(name);
    if (kind === "secret") {
      // With no placeholder, SST refuses to deploy until the secret is set
      secrets[name] =
        value === undefined
          ? new sst.Secret(name, mayBeUnsetAtDeploy ? "" : undefined)
          : new sst.Linkable(name, {
              properties: { value: $util.secret(value) },
            });
      continue;
    }
    if (value !== undefined) {
      environment[name] = value;
    } else if (kind === "deployed" && !mayBeUnsetAtDeploy) {
      throw new Error(`sst.config.ts gives no value for ${name}`);
    }
  }

  return { secrets, links: Object.values(secrets), environment };
}
