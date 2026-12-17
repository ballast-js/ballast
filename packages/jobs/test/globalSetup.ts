import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { Client } from "pg";
import { databaseUrl } from "./databaseUrl.js";
import * as schema from "./schema.js";

export default async function setup() {
  const url = databaseUrl();
  const name = url.pathname.slice(1);
  const adminUrl = new URL(url);
  adminUrl.pathname = "/postgres";

  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end();
  }

  const client = new Client({ connectionString: url.toString() });
  await client.connect();
  try {
    const statements = await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema));
    for (const statement of statements) await client.query(statement);
  } finally {
    await client.end();
  }
}
