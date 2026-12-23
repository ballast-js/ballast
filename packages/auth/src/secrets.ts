import { z } from "zod";

// Strict, so that a mistyped key or time is an error rather than a secret that's silently never accepted
const rotatedSecret = z.strictObject({
  current: z.string().min(1),
  previous: z.array(z.strictObject({ secret: z.string().min(1), expiresAt: z.iso.datetime() })),
});

function parseJson(json: string) {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    // Not the parser's message, which quotes its input
    throw new Error("The Better Auth secret setting isn't valid JSON");
  }
  const result = rotatedSecret.safeParse(value);
  if (!result.success) {
    throw new Error(`The Better Auth secret setting is invalid:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

/** The current secret, and the previous ones that are still accepted */
export function parseSecrets(setting: string): { current: string; previous: string[] } {
  if (setting.startsWith("{")) {
    const { current, previous } = parseJson(setting);
    const unexpired = previous.filter(({ expiresAt }) => Date.parse(expiresAt) > Date.now());
    return { current, previous: unexpired.map(({ secret }) => secret) };
  }
  const [current, ...previous] = setting.split(",");
  if (!current) throw new Error("The Better Auth secret setting has no current secret");
  return { current, previous: previous.filter(Boolean) };
}
