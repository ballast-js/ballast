import { Client } from "pg";

// The tests run against a real Postgres server. TEST_DATABASE_URL defaults to a local `ballast_test` database, created
// here if it's missing; each Vitest worker then makes its own `ballast_test_worker_<id>` copy.
export default async function setup() {
  const url = new URL(
    process.env["TEST_DATABASE_URL"] ?? "postgres://localhost/ballast_test",
  );
  process.env["TEST_DATABASE_URL"] = url.toString();
  const dbName = url.pathname.slice(1);

  // Connect to the server's maintenance database; the one we want may not exist yet.
  const adminUrl = new URL(url);
  adminUrl.pathname = "/postgres";
  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    const { rows } = await admin.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [dbName],
    );
    if (rows.length === 0) await admin.query(`CREATE DATABASE "${dbName}"`);
  } finally {
    await admin.end();
  }
}
