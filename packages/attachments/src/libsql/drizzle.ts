/** The three tables, made inside the app's own schema so its migrations include them */
import { sql } from "drizzle-orm";
import {
  index,
  integer,
  sqliteTable,
  text,
  unique,
  type SQLiteColumnBuilderBase,
} from "drizzle-orm/sqlite-core";

/** When a row was made, in milliseconds, set by the database */
const createdAt = () =>
  integer("created_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsec') * 1000 as integer))`)
    .notNull();

/**
 * `uploader` is the column for who uploaded a blob, since apps differ in what a user's id is. It should be nullable and
 * set itself to null when the user is deleted:
 *
 * ```ts
 * export const { blobs, attachments, blobVariants } = libsqlAttachmentTables(
 *   text("created_by_id").references(() => user.id, { onDelete: "set null" }),
 * );
 * ```
 */
export function libsqlAttachmentTables<TUploader extends SQLiteColumnBuilderBase>(uploader: TUploader) {
  // One file in the bucket
  const blobs = sqliteTable(
    "blobs",
    {
      id: integer("id").primaryKey({ autoIncrement: true }),
      // The object key in the bucket; the URL is derived from it
      key: text("key").notNull().unique(),
      filename: text("filename").notNull(),
      contentType: text("content_type").notNull(),
      // What the uploader declared, and what the upload URL was signed for
      byteSize: integer("byte_size").notNull(),
      // What's learned about the file later, such as image dimensions
      metadata: text("metadata", { mode: "json" }).$type<Record<string, unknown>>().notNull().default({}),
      createdById: uploader,
      createdAt: createdAt(),
    },
    (t) => [index("blobs_created_at_idx").on(t.createdAt)],
  );

  // Links a blob to any record
  const attachments = sqliteTable(
    "attachments",
    {
      id: integer("id").primaryKey({ autoIncrement: true }),
      name: text("name").notNull(),
      recordType: text("record_type").notNull(),
      // Text because not every kind of record has an integer id
      recordId: text("record_id").notNull(),
      blobId: integer("blob_id")
        .notNull()
        .references(() => blobs.id, { onDelete: "cascade" }),
      position: integer("position").notNull(),
      createdAt: createdAt(),
    },
    (t) => [
      // A blob is attached at most once, so purging an attachment can purge its blob
      unique().on(t.blobId),
      index("attachments_record_idx").on(t.recordType, t.recordId, t.name, t.position),
    ],
  );

  // A resized copy of a blob. Not a blob of its own: it can't be attached, and goes with the original.
  const blobVariants = sqliteTable(
    "blob_variants",
    {
      id: integer("id").primaryKey({ autoIncrement: true }),
      blobId: integer("blob_id")
        .notNull()
        .references(() => blobs.id, { onDelete: "cascade" }),
      name: text("name").notNull(),
      key: text("key").notNull().unique(),
      contentType: text("content_type").notNull(),
      byteSize: integer("byte_size").notNull(),
      width: integer("width").notNull(),
      height: integer("height").notNull(),
      createdAt: createdAt(),
    },
    (t) => [unique().on(t.blobId, t.name)],
  );

  return { blobs, attachments, blobVariants };
}

export type LibsqlAttachmentTables = ReturnType<typeof libsqlAttachmentTables<SQLiteColumnBuilderBase>>;
