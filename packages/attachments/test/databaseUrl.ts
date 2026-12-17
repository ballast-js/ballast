/** A database of this package's own, beside the one TEST_DATABASE_URL names */
export function databaseUrl(): URL {
  const url = new URL(process.env["TEST_DATABASE_URL"] ?? "postgres://localhost/ballast_test");
  url.pathname = `${url.pathname.replace(/_attachments$/, "")}_attachments`;
  return url;
}
