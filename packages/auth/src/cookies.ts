/** The name a `Set-Cookie` value is for */
const nameOf = (setCookie: string) => setCookie.split("=", 1)[0]!.trim();

/**
 * Adds `setCookies` to the response, except those for a cookie it sets itself: signing in or out mustn't be undone. Of
 * two for one name, the later one wins. A response that gets any is marked as not to be cached.
 */
export function addCookies(response: Response, setCookies: string[]) {
  const own = new Set(response.headers.getSetCookie().map(nameOf));
  const added = new Map(setCookies.map((setCookie) => [nameOf(setCookie), setCookie]));
  for (const [name, setCookie] of added) {
    if (own.has(name)) continue;
    response.headers.append("Set-Cookie", setCookie);
    response.headers.set("Cache-Control", "private, no-store");
  }
  return response;
}
