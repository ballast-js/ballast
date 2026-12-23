import { describe, expect, it, vi } from "vitest";
import { createAuthContexts, safeReturnTo } from "../src/index.js";
import { authSessionMiddleware, createAuthGuards, redirectWithCookies, type SessionSource } from "../src/server.js";
import { request } from "./helpers.js";

type Identity = { session: { userId: string } };

const contexts = createAuthContexts<string, Identity["session"]>();
const guards = createAuthGuards(contexts, { signInPath: (returnTo) => `/login?to=${encodeURIComponent(returnTo)}` });

/** The session middleware, over a source that says who's signed in */
function session(userId: string | null, { setCookies = [] as string[], loadUser = async (id: string) => id as string | null } = {}) {
  const sessions: SessionSource<Identity> = {
    read: async () => ({ identity: userId ? { session: { userId } } : null, setCookies }),
  };
  return authSessionMiddleware(contexts, { sessions, loadUser: ({ session }) => loadUser(session.userId) });
}

/** What a loader sees in the contexts */
const seen = async (middleware: ReturnType<typeof session>) => {
  let result: unknown;
  await request([middleware], ({ context }) => {
    result = { user: context.get(contexts.userContext), session: context.get(contexts.sessionContext) };
    return new Response("ok");
  });
  return result;
};

describe("authSessionMiddleware", () => {
  it("sets the user and session", async () => {
    expect(await seen(session("u1"))).toEqual({ user: "u1", session: { userId: "u1" } });
  });

  it("doesn't load a user without a session", async () => {
    const loadUser = vi.fn(async () => "u1");
    expect(await seen(session(null, { loadUser }))).toEqual({ user: null, session: null });
    expect(loadUser).not.toHaveBeenCalled();
  });

  it("counts someone whose user can't be loaded as signed out", async () => {
    expect(await seen(session("u1", { loadUser: async () => null }))).toEqual({ user: null, session: null });
  });

  it("adds the source's cookies to a redirect too, the later of two for a name winning", async () => {
    const response = await request(
      [session(null, { setCookies: ["a=1", "a=2"] }), guards.requireSignedIn],
      () => new Response("ok"),
    );
    expect(response.status).toBe(302);
    expect(response.headers.getSetCookie()).toEqual(["a=2"]);
  });

  it("leaves the contexts without defaults, so a missing middleware shows", async () => {
    await request([], ({ context }) => {
      expect(() => context.get(contexts.userContext)).toThrow("No value found for context");
      return new Response("ok");
    });
  });
});

describe("createAuthGuards", () => {
  const ok = () => new Response("ok");

  it.each([
    ["/messages?page=2", "/messages?page=2"],
    ["/messages.data?page=2&_routes=root", "/messages?page=2"],
    ["/_root.data", "/"],
    ["/messages/_.data", "/messages/"],
  ])("sends someone signed out from %s to sign in, to come back to %s", async (path, returnTo) => {
    const response = await request([session(null), guards.requireSignedIn], ok, { path });
    expect(response.headers.get("Location")).toBe(`/login?to=${encodeURIComponent(returnTo)}`);
  });

  it("lets someone signed in through, and keeps them off signed-out pages", async () => {
    expect((await request([session("u1"), guards.requireSignedIn], ok)).status).toBe(200);
    const response = await request([session("u1"), guards.signedOutOnly], ok);
    expect(response.headers.get("Location")).toBe("/");
    expect((await request([session(null), guards.signedOutOnly], ok)).status).toBe(200);
  });

  it("gives a loader the user, or redirects", async () => {
    let user: string | undefined;
    await request([session("u1")], (args) => {
      user = guards.requireUser(args);
      return new Response("ok");
    });
    expect(user).toBe("u1");

    const response = await request([session(null)], (args) => guards.requireUser(args), { path: "/x" }).catch(
      (thrown: Response) => thrown,
    );
    expect(response.headers.get("Location")).toBe("/login?to=%2Fx");
  });
});

describe("redirectWithCookies", () => {
  it("keeps the cookies, and nothing else of the response", () => {
    const from = new Response("body", { headers: [["Set-Cookie", "a=1"], ["Set-Cookie", "b=2"], ["X-Other", "1"]] });
    const response = redirectWithCookies("/next", from);
    expect(response.headers.get("Location")).toBe("/next");
    expect(response.headers.getSetCookie()).toEqual(["a=1", "b=2"]);
    expect(response.headers.get("X-Other")).toBeNull();
  });
});

describe("safeReturnTo", () => {
  it.each(["/", "/a/b?c=1#d"])("keeps %j", (value) => {
    expect(safeReturnTo(value)).toBe(value);
  });

  it.each([null, undefined, "", "https://example.com", "//example.com", "/\\example.com", "/\t/example.com"])(
    "refuses %j",
    (value) => {
      expect(safeReturnTo(value)).toBe("/");
      expect(safeReturnTo(value, "/home")).toBe("/home");
    },
  );
});
