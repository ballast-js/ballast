import { Client } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createDeployedMigrator } from "../src/pg/lambda.js";
import { migrationsFolder } from "./testDb.js";

// A database of this file's own, so that migrating it doesn't touch the ones the other tests use
const base = new URL(process.env["TEST_DATABASE_URL"]!);
const scratch = `${base.pathname.slice(1)}_lambda_${process.env["VITEST_POOL_ID"] ?? "0"}`;
const testDatabaseUrl = Object.assign(new URL(base), { pathname: `/${scratch}` }).toString();

async function admin(statement: string) {
  const client = new Client({ connectionString: base.toString() });
  await client.connect();
  try {
    await client.query(statement);
  } finally {
    await client.end();
  }
}

beforeAll(async () => {
  await admin(`DROP DATABASE IF EXISTS "${scratch}" WITH (FORCE)`);
  await admin(`CREATE DATABASE "${scratch}"`);
});
afterAll(() => admin(`DROP DATABASE IF EXISTS "${scratch}" WITH (FORCE)`));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const errors = () => ({
  use: vi.fn<() => void>(),
  report: vi.fn<(error: unknown, context?: unknown) => void>(),
  message: vi.fn<(message: string, context?: unknown) => void>(),
  flush: vi.fn<() => Promise<void>>(),
  wrap: <T>(handler: T) => handler,
});

describe("createDeployedMigrator", () => {
  it("connects to DATABASE_URL, through poolConfig when there is one", async () => {
    vi.stubEnv("DATABASE_URL", testDatabaseUrl);
    vi.spyOn(console, "log").mockImplementation(() => {});
    const poolConfig = vi.fn<(connectionString: string) => { connectionString: string }>((connectionString) => ({ connectionString }));
    await expect(createDeployedMigrator({ migrationsFolder })()).resolves.toMatchObject({ success: true });
    await createDeployedMigrator({ migrationsFolder, poolConfig })();
    expect(poolConfig).toHaveBeenCalledWith(testDatabaseUrl);
  });

  it("reports backfill problems and failures to the error reporter", async () => {
    vi.stubEnv("DATABASE_URL", testDatabaseUrl);
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reporter = errors();
    const failure = new Error("boom");
    await createDeployedMigrator({
      migrationsFolder,
      errors: reporter,
      backfills: [
        ["partial", async () => ({ problems: ["record 7"] })],
        ["broken", async () => Promise.reject(failure)],
      ],
    })();
    expect(reporter.message).toHaveBeenCalledWith("Backfill partial: 1 problem(s)", {
      level: "warning",
      tags: { area: "backfill", backfill: "partial" },
      extra: { problems: ["record 7"] },
    });
    expect(reporter.report).toHaveBeenCalledWith(failure, { tags: { area: "backfill", backfill: "broken" } });
  });
});
