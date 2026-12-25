/** The three tables, made inside the app's own schema so its migrations include them */
import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  type PgColumnBuilderBase,
} from "drizzle-orm/pg-core";

/**
 * `uploader` is the column for who uploaded a blob, since apps differ in what a user's id is. It should be nullable and
 * set itself to null when the user is deleted:
 *
 * ```ts
 * export const { blobs, attachments, blobVariants } = pgAttachmentTables(
 *   text("created_by_id").references(() => user.id, { onDelete: "set null" }),
 * );
 * ```
 */
export function pgAttachmentTables<TUploader extends PgColumnBuilderBase>(uploader: TUploader) {
  // One file in the bucket
  const blobs = pgTable(
    "blobs",
    {
      id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
      // The object key in the bucket; the URL is derived from it
      key: text("key").notNull().unique(),
      filename: text("filename").notNull(),
      contentType: text("content_type").notNull(),
      // What the uploader declared, and what the upload URL was signed for
      byteSize: integer("byte_size").notNull(),
      // What's learned about the file later, such as image dimensions
      metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
      createdById: uploader,
      createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    },
    (t) => [index("blobs_created_at_idx").on(t.createdAt)],
  );

  // Links a blob to any record
  const attachments = pgTable(
    "attachments",
    {
      id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
      name: text("name").notNull(),
      recordType: text("record_type").notNull(),
      // Text because not every kind of record has an integer id
      recordId: text("record_id").notNull(),
      blobId: integer("blob_id")
        .notNull()
        .references(() => blobs.id, { onDelete: "cascade" }),
      position: integer("position").notNull(),
      createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    },
    (t) => [
      // A blob is attached at most once, so purging an attachment can purge its blob
      unique().on(t.blobId),
      index("attachments_record_idx").on(t.recordType, t.recordId, t.name, t.position),
    ],
  );

  // A resized copy of a blob. Not a blob of its own: it can't be attached, and goes with the original.
  const blobVariants = pgTable(
    "blob_variants",
    {
      id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
      blobId: integer("blob_id")
        .notNull()
        .references(() => blobs.id, { onDelete: "cascade" }),
      name: text("name").notNull(),
      key: text("key").notNull().unique(),
      contentType: text("content_type").notNull(),
      byteSize: integer("byte_size").notNull(),
      width: integer("width").notNull(),
      height: integer("height").notNull(),
      createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    },
    (t) => [unique().on(t.blobId, t.name)],
  );

  return { blobs, attachments, blobVariants };
}

export type PgAttachmentTables = ReturnType<typeof pgAttachmentTables<PgColumnBuilderBase>>;
