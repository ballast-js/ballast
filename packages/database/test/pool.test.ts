import { afterEach, describe, expect, it, vi } from "vitest";
import { createPgPool } from "../src/pg/pool.js";

const connectionString = process.env["TEST_DATABASE_URL"]!;

let pool: ReturnType<typeof createPgPool> | undefined;

afterEach(async () => {
  await pool?.end();
  pool = undefined;
  vi.restoreAllMocks();
});

/** The value of a setting in a session from the pool */
async function show(setting: string) {
  const { rows } = await pool!.query(`SHOW ${setting}`);
  return Object.values(rows[0])[0];
}

describe("createPgPool", () => {
  it("has settings that suit Lambda", () => {
    pool = createPgPool({ connectionString });
    expect(pool.options).toMatchObject({ max: 3, idleTimeoutMillis: 300_000, allowExitOnIdle: true });
  });

  it("lets them be replaced", () => {
    pool = createPgPool({ connectionString, max: 10, idleTimeoutMillis: 0, allowExitOnIdle: false });
    expect(pool.options).toMatchObject({ max: 10, idleTimeoutMillis: 0, allowExitOnIdle: false });
  });

  it("runs sessions in UTC", async () => {
    pool = createPgPool({ connectionString });
    expect(await show("timezone")).toBe("UTC");
    // Set by the pool, not just the server's own default
    const { rows } = await pool.query("SELECT source FROM pg_settings WHERE name = 'TimeZone'");
    expect(rows[0].source).toBe("client");
  });

  it("keeps UTC when given other session options", async () => {
    pool = createPgPool({ connectionString, options: "-c statement_timeout=5000" });
    expect(await show("timezone")).toBe("UTC");
    expect(await show("statement_timeout")).toBe("5s");
  });

  it("logs a broken idle connection instead of throwing", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    pool = createPgPool({ connectionString });
    const error = new Error("terminated");
    pool.emit("error", error);
    expect(log).toHaveBeenCalledWith(expect.any(String), error);
  });

  it("hands a broken idle connection to onError when there is one", () => {
    const onError = vi.fn();
    pool = createPgPool({ connectionString, onError });
    const error = new Error("terminated");
    pool.emit("error", error);
    expect(onError).toHaveBeenCalledWith(error);
  });
});
