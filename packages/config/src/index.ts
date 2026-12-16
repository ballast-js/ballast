/**
 * Declaring an app's settings.
 *
 * A manifest is imported by the app **and** by `sst.config.ts`, which runs without the app's environment. Keep it in a
 * file of its own that imports nothing from the app.
 */
import { z } from "zod";

/**
 * - `secret`: an `sst.Secret` of the same name, linked to whatever needs it.
 * - `deployed`: `sst.config.ts` works the value out (a queue's URL, a stage name), and must supply it.
 * - `variable`: `sst.config.ts` may supply a value; many are only ever set locally.
 */
export type SettingKind = "secret" | "deployed" | "variable";

export type Setting<
  Kind extends SettingKind = SettingKind,
  Schema extends z.ZodType = z.ZodType,
> = {
  readonly kind: Kind;
  readonly schema: Schema;
  /** Whether a deploy can go ahead without a value */
  readonly mayBeUnsetAtDeploy: boolean;
  /** Not needed anywhere */
  optional(): Setting<Kind, z.ZodOptional<Schema>>;
  /** Needed for a deploy, but not to run locally or in tests */
  optionalLocally(): Setting<Kind, z.ZodOptional<Schema>>;
};

export type Manifest = Record<string, Setting>;

/** What the app gets: each setting's validated value, under its name */
export type Env<M extends Manifest> = {
  [Name in keyof M]: z.output<M[Name]["schema"]>;
};

function setting<Kind extends SettingKind, Schema extends z.ZodType>(
  kind: Kind,
  schema: Schema,
  mayBeUnsetAtDeploy: boolean,
): Setting<Kind, Schema> {
  return {
    kind,
    schema,
    mayBeUnsetAtDeploy,
    optional: () => setting(kind, schema.optional(), true),
    optionalLocally: () => setting(kind, schema.optional(), false),
  };
}

export function secret(): Setting<"secret", z.ZodString>;
export function secret<Schema extends z.ZodType>(
  schema: Schema,
): Setting<"secret", Schema>;
export function secret(schema: z.ZodType = z.string()) {
  return setting("secret", schema, false);
}

export function deployed(): Setting<"deployed", z.ZodString>;
export function deployed<Schema extends z.ZodType>(
  schema: Schema,
): Setting<"deployed", Schema>;
export function deployed(schema: z.ZodType = z.string()) {
  return setting("deployed", schema, false);
}

export function variable(): Setting<"variable", z.ZodString>;
export function variable<Schema extends z.ZodType>(
  schema: Schema,
): Setting<"variable", Schema>;
export function variable(schema: z.ZodType = z.string()) {
  return setting("variable", schema, false);
}

export function defineConfig<M extends Manifest>(manifest: M): M {
  return manifest;
}

/**
 * Validates `source` against the manifest, and throws naming every setting that's wrong (never its value). An empty
 * string counts as unset, since that's the placeholder of an optional secret.
 */
export function parseEnv<M extends Manifest>(
  manifest: M,
  source: Record<string, string | undefined>,
): Env<M>;
// Overloaded because the schema is assembled key by key at run time, which TypeScript can't follow back to `Env<M>`
export function parseEnv(
  manifest: Manifest,
  source: Record<string, string | undefined>,
) {
  const shape = Object.fromEntries(
    Object.entries(manifest).map(([name, { schema }]) => [name, schema]),
  );
  const set = Object.fromEntries(
    Object.entries(source).filter(([, value]) => value !== ""),
  );
  return z.object(shape).parse(set);
}
