import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { databaseUrl } from "./databaseUrl.js";
import { attachments, blobs, users } from "./schema.js";

export const pool = new Pool({ connectionString: databaseUrl().toString(), max: 4 });
export const db = drizzle({ client: pool });

export const emptyDb = () => db.execute(sql`truncate users, blobs, attachments, blob_variants, work_claims restart identity cascade`);

export async function insertTestUser() {
  const id = randomUUID();
  await db.insert(users).values({ id });
  return id;
}

export async function insertBlob(createdById: string, overrides: Partial<typeof blobs.$inferInsert> = {}) {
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
}

export async function insertAttachment({
  recordType,
  recordId,
  name,
  createdById,
  position = 0,
  blob,
}: {
  recordType: string;
  recordId: string | number;
  name: string;
  createdById: string;
  position?: number;
  blob?: Partial<typeof blobs.$inferInsert>;
}) {
  const stored = await insertBlob(createdById, blob);
  const [attachment] = await db
    .insert(attachments)
    .values({ recordType, recordId: String(recordId), name, blobId: stored.id, position })
    .returning();
  return { ...attachment!, blob: stored };
}
