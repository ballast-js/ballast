import { createClient } from "@libsql/client";
import { createLibsqlWorkClaims, libsqlWorkClaimsTable } from "@ballast-js/jobs/libsql/claims";
import { eq } from "drizzle-orm";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import { drizzle } from "drizzle-orm/libsql";
import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll } from "vitest";
import { libsqlAttachmentTables } from "../src/libsql/drizzle.js";
import { createLibsqlImageVariants } from "../src/libsql/images.js";
import { createLibsqlAttachments } from "../src/libsql/server.js";
import type { Harness } from "./harness.js";

const users = sqliteTable("users", { id: text("id").primaryKey() });
const tables = libsqlAttachmentTables(text("created_by_id").references(() => users.id, { onDelete: "set null" }));
const workClaims = libsqlWorkClaimsTable();
const schema = { users, workClaims, ...tables };

/** A database in a file of its own, for one test file */
export function libsqlHarness() {
  const directory = mkdtempSync(path.join(tmpdir(), "ballast-attachments-"));
  const client = createClient({ url: `file:${directory}/test.db` });
  const db = drizzle({ client, casing: "snake_case" });
  const { blobs, attachments, blobVariants } = tables;

  beforeAll(async () => {
    const statements = await generateSQLiteMigration(
      await generateSQLiteDrizzleJson({}),
      await generateSQLiteDrizzleJson(schema, undefined, "snake_case"),
    );
    for (const statement of statements) await client.execute(statement);
  });
  afterAll(() => {
    client.close();
    rmSync(directory, { recursive: true, force: true });
  });

  async function insertTestUser() {
    const id = randomUUID();
    await db.insert(users).values({ id });
    return id;
  }
  const insertBlob: Harness["insertBlob"] = async (createdById, overrides = {}) => {
    const [blob] = await db
      .insert(blobs)
      .values({
        key: `uploads/${randomUUID()}.jpg`,
        filename: "photo.jpg",
        contentType: "image/jpeg",
        byteSize: 1000,
        createdById,
        ...overrides,
      })
      .returning();
    return blob!;
  };

  const harness: Harness = {
    createAttachments: (config) => createLibsqlAttachments<string>({ ...config, db, tables }),
    createImageVariants: (config) => createLibsqlImageVariants({ ...config, db, tables }),
    claims: createLibsqlWorkClaims({ db, table: workClaims }),
    async empty() {
      for (const table of [blobVariants, attachments, blobs, users, workClaims]) await db.delete(table);
    },
    insertTestUser,
    insertBlob,
    async insertAttachment({ recordType, recordId, name, createdById, position = 0, blob }) {
      const stored = await insertBlob(createdById, blob);
      const [attachment] = await db
        .insert(attachments)
        .values({ recordType, recordId: String(recordId), name, blobId: stored.id, position })
        .returning();
      return { ...attachment!, blob: stored };
    },
    insertVariants: (rows) => db.insert(blobVariants).values([rows].flat()),
    deleteBlob: (id) => db.delete(blobs).where(eq(blobs.id, id)),
    blobs: () => db.select().from(blobs),
    attachments: () => db.select().from(attachments),
    variants: () => db.select().from(blobVariants),
    workClaims: () => db.select().from(workClaims),
  };
  return { ...harness, db };
}
