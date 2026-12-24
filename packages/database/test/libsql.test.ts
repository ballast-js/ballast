import { createClient } from "@libsql/client";
import { sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createLibsqlMigratorHandler } from "../src/libsql/migrator.js";
import { createLibsqlTestDatabase } from "../src/libsql/testing.js";

const people = sqliteTable("people", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
});

const directory = mkdtempSync(path.join(tmpdir(), "ballast-libsql-"));
const migrationsFolder = path.join(directory, "drizzle");
mkdirSync(path.join(migrationsFolder, "meta"), { recursive: true });
writeFileSync(
  path.join(migrationsFolder, "0000_people.sql"),
  "CREATE TABLE people (id integer PRIMARY KEY AUTOINCREMENT, name text NOT NULL);",
);
writeFileSync(
  path.join(migrationsFolder, "meta/_journal.json"),
  JSON.stringify({
    version: "7",
    dialect: "sqlite",
    entries: [{ idx: 0, version: "6", when: 1, tag: "0000_people", breakpoints: true }],
  }),
);
afterAll(() => rmSync(directory, { recursive: true, force: true }));

describe("the libSQL migrator", () => {
  const url = `file:${path.join(directory, "migrated.db")}`;

  it("migrates, then runs the backfills, and can run again", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const run = vi.fn(async () => ({ problems: ["one"] }));
    const onProblems = vi.fn();
    const migrate = createLibsqlMigratorHandler({
      createClient,
      config: () => ({ url }),
      migrationsFolder,
      backfills: [["names", run]],
      onProblems,
    });
    await migrate();
    await migrate();

    const client = createClient({ url });
    expect((await client.execute("select count(*) as n from people")).rows[0]!["n"]).toBe(0);
    client.close();
    expect(run).toHaveBeenCalledTimes(2);
    expect(onProblems).toHaveBeenCalledWith("names", ["one"]);
    vi.restoreAllMocks();
  });
});

describe("a libSQL test database", () => {
  const { db, setupDb, teardownDb, resetDb, rollbackDb } = createLibsqlTestDatabase({
    schema: { people },
    migrationsFolder,
  });
  const names = async () => (await db.select().from(people)).map((person) => person.name);

  beforeAll(async () => {
    await setupDb();
    await db.insert(people).values({ name: "seeded" });
  });
  afterAll(() => teardownDb());
  beforeEach(() => resetDb());
  afterEach(() => rollbackDb());

  it("lets code under test commit its own transactions", async () => {
    await db.transaction(async (tx) => {
      await tx.insert(people).values({ name: "Ada" });
    });
    expect(await names()).toEqual(["seeded", "Ada"]);
  });

  it("undoes what the last test wrote, keeping what was there before", async () => {
    expect(await names()).toEqual(["seeded"]);
    await db.run(sql`delete from people`);
  });

  it("undoes deletions too", async () => {
    expect(await names()).toEqual(["seeded"]);
  });
});
