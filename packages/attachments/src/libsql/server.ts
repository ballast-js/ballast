/**
 * Files attached to records, in the style of ActiveStorage. The flow is
 *
 *   createDirectUpload   the browser PUTs the file straight to storage
 *   attachBlob           the server checks the store, then hangs the blob on a record
 *   getAttachments       read them back, with URLs
 *   removeAttachment / purgeAttachments   delete, and the stored file with it
 *
 * Who may change a record is the app's to decide, before calling these.
 */
import { retryWhileBusy } from "@ballast-js/core/busy";
import { and, asc, eq, inArray, lt, max, notExists, sql } from "drizzle-orm";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import { createAttachmentsFrom, type AttachmentsConfigFor } from "../attachments.js";
import type { AttachmentQueries, RecordRef } from "../queries.js";
import type { LibsqlAttachmentTables } from "./drizzle.js";

export * from "../attachments-exports.js";

/** Any drizzle libSQL database or transaction */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type LibsqlDb = BaseSQLiteDatabase<"async", any, any, any>;
/** Enough to read with, so an app's read-only handle fits */
export type LibsqlReadDb = Pick<LibsqlDb, "select">;

export type LibsqlAttachmentsConfig = AttachmentsConfigFor<LibsqlDb> & { tables: LibsqlAttachmentTables };

/** Attachments' statements on libSQL */
export function libsqlAttachmentQueries(tables: LibsqlAttachmentTables): AttachmentQueries<LibsqlDb, LibsqlReadDb> {
  const { attachments, blobs, blobVariants } = tables;
  const matching = ({ recordType, recordId, name }: RecordRef) =>
    and(
      eq(attachments.recordType, recordType),
      eq(attachments.recordId, recordId),
      name === undefined ? undefined : eq(attachments.name, name),
    );
  const unattached = (db: LibsqlDb) =>
    notExists(
      db
        .select({ one: sql`1` })
        .from(attachments)
        .where(eq(attachments.blobId, blobs.id)),
    );
  // SQLite has one writer, and a libSQL transaction takes its lock as it begins, so no key is needed. While another
  // holds it, beginning fails rather than waits, and waiting inside the driver would block the one holding it.
  const withLock: AttachmentQueries<LibsqlDb, LibsqlReadDb>["withLock"] = (db, _key, fn) =>
    retryWhileBusy(() => db.transaction((tx) => fn(tx)));

  return {
    async insertBlob(values, db) {
      const [blob] = await retryWhileBusy(() => db.insert(blobs).values(values).returning());
      return blob;
    },
    async findUpload(blobId, createdById, db) {
      const [blob] = await db
        .select()
        .from(blobs)
        .where(and(eq(blobs.id, blobId), eq(blobs.createdById, createdById)));
      return blob;
    },
    async isAttached(blobId, db) {
      return (await db.$count(attachments, eq(attachments.blobId, blobId))) > 0;
    },
    async deleteBlob(blobId, db) {
      await retryWhileBusy(() => db.delete(blobs).where(eq(blobs.id, blobId)));
    },
    async deleteUnattachedBlob(blobId, db) {
      const deleted = await retryWhileBusy(() =>
        db
          .delete(blobs)
          .where(and(eq(blobs.id, blobId), unattached(db)))
          .returning({ id: blobs.id }),
      );
      return deleted.length > 0;
    },
    async findUnattachedBlobs(olderThan, limit, db) {
      return db
        .select({ id: blobs.id, key: blobs.key })
        .from(blobs)
        .where(and(lt(blobs.createdAt, olderThan), unattached(db)))
        .orderBy(asc(blobs.createdAt), asc(blobs.id))
        .limit(limit);
    },
    withLock,
    async countAttachments(record, db) {
      return db.$count(attachments, matching(record));
    },
    async highestPosition(record, db) {
      const [row] = await db
        .select({ highest: max(attachments.position) })
        .from(attachments)
        .where(matching(record));
      return row?.highest ?? null;
    },
    async insertAttachment(values, db) {
      const [row] = await db.insert(attachments).values(values).returning({ id: attachments.id });
      return row;
    },
    async attachedBlobs({ attachmentId, ...record }, db) {
      return db
        .select({ id: blobs.id, key: blobs.key })
        .from(attachments)
        .innerJoin(blobs, eq(blobs.id, attachments.blobId))
        .where(and(matching(record), attachmentId === undefined ? undefined : eq(attachments.id, attachmentId)));
    },
    async attachmentIds(record, db) {
      const rows = await db.select({ id: attachments.id }).from(attachments).where(matching(record));
      return rows.map((row) => row.id);
    },
    async setPosition(attachmentId, position, db) {
      await db.update(attachments).set({ position }).where(eq(attachments.id, attachmentId));
    },
    async listAttachments(recordType, recordIds, name, db) {
      return db
        .select({
          id: attachments.id,
          blobId: blobs.id,
          recordId: attachments.recordId,
          key: blobs.key,
          filename: blobs.filename,
          contentType: blobs.contentType,
          byteSize: blobs.byteSize,
        })
        .from(attachments)
        .innerJoin(blobs, eq(blobs.id, attachments.blobId))
        .where(
          and(
            eq(attachments.recordType, recordType),
            eq(attachments.name, name),
            inArray(attachments.recordId, recordIds),
          ),
        )
        .orderBy(asc(attachments.position), asc(attachments.id));
    },
    async listVariants(blobIds, db) {
      return db
        .select({ blobId: blobVariants.blobId, name: blobVariants.name, key: blobVariants.key })
        .from(blobVariants)
        .where(inArray(blobVariants.blobId, blobIds));
    },
    async variantKeys(blobId, db) {
      const rows = await db.select({ key: blobVariants.key }).from(blobVariants).where(eq(blobVariants.blobId, blobId));
      return rows.map((row) => row.key);
    },
    async variantNames(blobId, db) {
      const rows = await db.select({ name: blobVariants.name }).from(blobVariants).where(eq(blobVariants.blobId, blobId));
      return rows.map((row) => row.name);
    },
    async findAttachedBlob(blobId, db) {
      const [row] = await db
        .select({ blob: blobs, recordType: attachments.recordType, name: attachments.name })
        .from(blobs)
        .innerJoin(attachments, eq(attachments.blobId, blobs.id))
        .where(eq(blobs.id, blobId));
      return row;
    },
    async updateBlob(blobId, values, db) {
      await retryWhileBusy(() => db.update(blobs).set(values).where(eq(blobs.id, blobId)));
    },
    async insertVariant(values, db) {
      await retryWhileBusy(() => db.insert(blobVariants).values(values));
    },
  };
}

/** `TId` is the type of the uploader's id */
export function createLibsqlAttachments<TId extends string | number>({ tables, ...config }: LibsqlAttachmentsConfig) {
  return createAttachmentsFrom<TId, LibsqlDb, LibsqlReadDb>(libsqlAttachmentQueries(tables), config);
}
