import type { Session } from "better-auth";
import { beforeEach, describe, expect, it } from "vitest";
import {
  betterAuthRoute,
  betterAuthSessions,
  currentSecret,
  rotateSessionCookiesMiddleware,
} from "../src/better-auth.js";
import { createAuthContexts } from "../src/index.js";
import { authSessionMiddleware } from "../src/server.js";
import { authWith, type Db, emptyDb, NEW, OLD, ORIGIN, request, signUp, toCookieHeader } from "./helpers.js";

let db: Db;

beforeEach(() => {
  db = emptyDb();
});

/** A time an hour from now, or an hour ago with -1 */
const inAnHour = (direction: 1 | -1) => new Date(Date.now() + direction * 60 * 60 * 1000).toISOString();

/** The setting as JSON, with the previous secret expiring then */
const rotated = (expiresAt: string) => JSON.stringify({ current: NEW, previous: [{ secret: OLD, expiresAt }] });

const BOTH = `${NEW},${OLD}`;

/** The two ways to use rotation, which should behave the same */
const ways = [
  [
    "rotateSessionCookiesMiddleware",
    async (setting: string, options: Parameters<typeof request>[2] & { setsCookie?: string }) => {
      const auth = authWith(db, currentSecret(setting));
      let email: string | undefined;
      const response = await request(
        [rotateSessionCookiesMiddleware(auth, { secret: setting })],
        async ({ request }) => {
          email = (await auth.api.getSession({ headers: request.headers }))?.user.email;
          return new Response("ok", { headers: options.setsCookie ? { "Set-Cookie": options.setsCookie } : {} });
        },
        options,
      );
      return { email, response };
    },
  ],
  [
    "betterAuthSessions",
    async (setting: string, options: Parameters<typeof request>[2] & { setsCookie?: string }) => {
      const auth = authWith(db, currentSecret(setting));
      const contexts = createAuthContexts<string, Session>();
      let email: string | undefined;
      const response = await request(
        [
          authSessionMiddleware(contexts, {
            sessions: betterAuthSessions(auth, { secret: setting }),
            loadUser: async ({ user }) => user.email,
          }),
        ],
        ({ context }) => {
          email = context.get(contexts.userContext) ?? undefined;
          return new Response("ok", { headers: options.setsCookie ? { "Set-Cookie": options.setsCookie } : {} });
        },
        options,
      );
      return { email, response };
    },
  ],
] as const;

describe.each(ways)("rotation with %s", (_, visit) => {
  it.each(["GET", "POST"])("keeps someone signed in on a %s with the previous secret", async (method) => {
    const { email, response } = await visit(BOTH, { method, cookie: await signUp(db, OLD) });

    expect(email).toBe("a@example.com");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    // What the browser now holds works without the previous secret
    const later = await visit(NEW, { cookie: toCookieHeader(response.headers) });
    expect(later.email).toBe("a@example.com");
  });

  it("doesn't accept the previous secret once it has been dropped", async () => {
    expect((await visit(NEW, { cookie: await signUp(db, OLD) })).email).toBeUndefined();
  });

  it("accepts a previous secret until it expires", async () => {
    expect((await visit(rotated(inAnHour(1)), { cookie: await signUp(db, OLD) })).email).toBe("a@example.com");
  });

  it("doesn't accept a previous secret that has expired", async () => {
    expect((await visit(rotated(inAnHour(-1)), { cookie: await signUp(db, OLD) })).email).toBeUndefined();
  });

  it("ignores a cookie signed with some other secret", async () => {
    const cookie = await signUp(db, "another-secret-that-is-long-enough-too");
    const { email, response } = await visit(BOTH, { cookie });
    expect(email).toBeUndefined();
    expect(response.headers.get("Cache-Control")).toBeNull();
  });

  it("leaves a current cookie alone", async () => {
    const { email, response } = await visit(BOTH, { cookie: await signUp(db, NEW) });
    expect(email).toBe("a@example.com");
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it("doesn't undo a cookie that the response sets itself", async () => {
    const signOut = "better-auth.session_token=; Max-Age=0";
    const { response } = await visit(BOTH, { cookie: await signUp(db, OLD), setsCookie: signOut });
    expect(response.headers.getSetCookie()).toEqual([signOut]);
  });

  it("keeps a browser-session cookie one, without remember me", async () => {
    const { response } = await visit(BOTH, { cookie: await signUp(db, OLD, false) });
    const cookies = response.headers.getSetCookie();
    expect(cookies).toHaveLength(2);
    expect(cookies.join()).not.toContain("Max-Age");
  });
});

describe("betterAuthSessions", () => {
  const read = (cookie: string) =>
    betterAuthSessions(authWith(db, NEW), { secret: NEW }).read(new Request(ORIGIN, { headers: { cookie } }));

  it("passes on the cookie set when getSession extends a session", async () => {
    const cookie = await signUp(db, NEW);
    // Last extended long enough ago to be due again
    db["session"]![0]!["expiresAt"] = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    const { identity, setCookies } = await read(cookie);
    expect(identity?.user.email).toBe("a@example.com");
    expect(setCookies.join()).toContain("better-auth.session_token=");
  });

  it("passes on the cookies that end a session that's gone", async () => {
    const cookie = await signUp(db, NEW);
    db["session"]!.length = 0;
    const { identity, setCookies } = await read(cookie);
    expect(identity).toBeNull();
    expect(setCookies.join()).toContain("Max-Age=0");
  });

  it("refuses an auth that wasn't given the current secret", async () => {
    const sessions = betterAuthSessions(authWith(db, BOTH), { secret: BOTH });
    await expect(sessions.read(new Request(ORIGIN))).rejects.toThrow("currentSecret");
  });
});

describe("currentSecret", () => {
  it.each([NEW, BOTH, rotated("2030-01-01T00:00:00Z")])("is the first or current one", (setting) => {
    expect(currentSecret(setting)).toBe(NEW);
  });

  it.each([
    ["a date without a time", rotated("2030-01-01")],
    ["a mistyped key", rotated(inAnHour(1)).replace("expiresAt", "expiryAt")],
    ["broken JSON", rotated(inAnHour(1)).slice(0, -1)],
    ["no current secret", `,${OLD}`],
  ])("rejects %s, without repeating the secrets", (_, setting) => {
    expect(() => currentSecret(setting)).toThrow(/secret/);
    expect(() => currentSecret(setting)).not.toThrow(new RegExp(`${NEW}|${OLD}`));
  });
});

describe("betterAuthRoute", () => {
  it("hands requests to Better Auth", async () => {
    const { loader, action } = betterAuthRoute(authWith(db, NEW));
    const response = await loader({ request: new Request(`${ORIGIN}/api/auth/ok`) });
    expect(response.status).toBe(200);
    expect(action).toBe(loader);
  });
});
