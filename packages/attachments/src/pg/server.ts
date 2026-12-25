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
import { withPgAdvisoryLock } from "@ballast-js/database";
import { and, asc, eq, inArray, lt, max, notExists, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { PgAttachmentTables } from "./drizzle.js";
import { defineVariantsJob, type VariantsOptions } from "./variants-job.js";
import {
  acceptsAnyContentType,
  acceptsContentType,
  attachmentDefinition,
  describeBytes,
  describeContentTypes,
  maxUploadBytes,
  uploadContentTypes,
  variantUrl,
  type AttachmentDefinitions,
} from "../index.js";
import { downloadDisposition, newUploadKey, type FileStore } from "../store.js";

export {
  downloadDisposition,
  newUploadKey,
  variantKey,
  type FileStore,
  type PresignRequest,
  type PresignedUpload,
  type StoredObjectInfo,
} from "../store.js";

/** Any drizzle Postgres database or transaction */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type PgDb = PgDatabase<PgQueryResultHKT, any, any>;
/** Enough to read with, so an app's read-only handle fits */
export type PgReadDb = Pick<PgDb, "select">;

export type Attachment = {
  id: number;
  url: string;
  filename: string;
  contentType: string;
  byteSize: number;
  /** URLs of the variants generated so far, by name (see variantUrl). */
  variants: Record<string, string>;
};

export type AttachResult = { attachment: Attachment } | { error: string };

export class AttachmentsChangedError extends Error {
  constructor() {
    super("The attachments changed while reordering");
    this.name = "AttachmentsChangedError";
  }
}

export type { VariantsClaims, VariantsOptions, VariantsQueue } from "./variants-job.js";

export type AttachedFile = {
  blobId: number;
  recordType: string;
  recordId: string;
  name: string;
  /** Whether the attachment's definition names image variants */
  hasVariants: boolean;
};

export type AttachmentsConfig = {
  /** Used when a call isn't given one */
  db: PgDb;
  tables: PgAttachmentTables;
  definitions: AttachmentDefinitions;
  store: FileStore;
  /**
   * Called after a file is attached. Where the app queues its job that runs `generateVariants`, when `hasVariants`.
   * A failure is logged and doesn't fail the attach.
   */
  onAttached?: (attached: AttachedFile) => Promise<unknown>;
  /**
   * Has images' variants made in a background job, which is defined on your queue and queued on each attach. Call
   * `createPgAttachments` once per queue: job names have to be unique.
   */
  variants?: VariantsOptions;
};

/** `TId` is the type of the uploader's id */
export function createPgAttachments<TId extends string | number>({
  db,
  tables,
  definitions,
  store,
  onAttached,
  variants,
}: AttachmentsConfig) {
  const { attachments, blobs, blobVariants } = tables;
  const contentTypes = uploadContentTypes(definitions);
  const anyContentType = acceptsAnyContentType(definitions);
  const maxBytes = maxUploadBytes(definitions);
  const variantsJob = variants && defineVariantsJob({ db, tables, definitions, store }, variants);

  /** Queues the job that makes a blob's variants: for backfills and repairs, as attaching does it for new files */
  async function queueVariants(blobId: number): Promise<void> {
    if (!variantsJob) throw new Error("Give createPgAttachments `variants` to queue the job that makes them");
    await variantsJob.perform({ blobId });
  }

  /**
   * Starts an upload: records a blob for the file the browser says it's about
   * to send, and returns a URL to PUT it to. The URL is signed for exactly
   * `byteSize` bytes of `contentType`.
   */
  async function createDirectUpload(
    {
      filename,
      contentType,
      byteSize,
      createdById,
      download = false,
      publicRead = false,
    }: {
      filename: string;
      contentType: string;
      byteSize: number;
      createdById: TId;
      /** Serve the file so browsers download it under `filename`, rather than showing it */
      download?: boolean;
      /** Make the file readable by anyone, for a bucket whose files aren't public by default */
      publicRead?: boolean;
    },
    dbOrTx: PgDb = db,
  ): Promise<{ blobId: number; uploadUrl: string; headers: Record<string, string> } | { error: string }> {
    // A browser reports no type for a file it doesn't know
    const type = contentType || (anyContentType ? "application/octet-stream" : "");
    if (!anyContentType && !contentTypes.includes(type)) {
      return {
        error: `Files must be ${describeContentTypes(contentTypes)}`,
      };
    }
    if (
      !Number.isInteger(byteSize) ||
      byteSize < 1 ||
      byteSize > maxBytes
    ) {
      return { error: `Files can be at most ${describeBytes(maxBytes)}` };
    }

    const key = newUploadKey(filename);
    const [blob] = await dbOrTx
      .insert(blobs)
      .values({
        key,
        filename: filename.slice(0, 255),
        contentType: type,
        byteSize,
        createdById,
      })
      .returning({ id: blobs.id });
    if (!blob) throw new Error("Inserting the blob returned no row");
    const presigned = await store.presignUpload({
      key,
      contentType: type,
      byteSize,
      ...(download ? { contentDisposition: downloadDisposition(filename.slice(0, 255)) } : {}),
      ...(publicRead ? { publicRead } : {}),
    });
    const { url, headers } =
      typeof presigned === "string" ? { url: presigned, headers: { "Content-Type": type } } : presigned;
    return { blobId: blob.id, uploadUrl: url, headers };
  }

  /**
   * Deletes a blob's row (and any attachment with it, and its variants' rows) and
   * returns the keys of its stored files, the original and its variants, which
   * are the caller's to delete (see purgeBlob, or once a transaction commits).
   */
  async function deleteBlobRow(
    blob: { id: number; key: string },
    dbOrTx: PgDb,
  ): Promise<string[]> {
    const variants = await dbOrTx
      .select({ key: blobVariants.key })
      .from(blobVariants)
      .where(eq(blobVariants.blobId, blob.id));
    await dbOrTx.delete(blobs).where(eq(blobs.id, blob.id));
    return [blob.key, ...variants.map((variant) => variant.key)];
  }

  /** deleteBlobRow, and the stored files with it. */
  async function purgeBlob(
    blob: { id: number; key: string },
    dbOrTx: PgDb,
  ): Promise<void> {
    for (const key of await deleteBlobRow(blob, dbOrTx)) {
      await store.delete(key);
    }
  }

  /**
   * Attaches an uploaded blob to a record. The browser is only trusted to say
   * which blob: it must be one this member created and that isn't attached
   * yet, and S3 is asked whether the file really arrived with the size and
   * type it was declared as, and whether the attachment allows it. A blob that
   * fails a check is purged rather than left behind. A `many` attachment that
   * is full refuses another; a single one replaces what was there.
   */
  async function attachBlob(
    {
      recordType,
      recordId,
      name,
      blobId,
      actorId,
    }: {
      recordType: string;
      recordId: string | number;
      name: string;
      blobId: number;
      actorId: TId;
    },
    dbOrTx: PgDb = db,
  ): Promise<AttachResult> {
    const definition = attachmentDefinition(definitions, recordType, name);
    if (!definition) return { error: "That can't have files attached" };

    const [blob] = await dbOrTx
      .select()
      .from(blobs)
      .where(and(eq(blobs.id, blobId), eq(blobs.createdById, actorId)));
    if (!blob) return { error: "That upload wasn't found" };
    const [already] = await dbOrTx
      .select({ id: attachments.id })
      .from(attachments)
      .where(eq(attachments.blobId, blob.id));
    if (already) return { error: "That upload is already attached" };

    const stored = await store.head(blob.key);
    if (!stored) {
      await purgeBlob(blob, dbOrTx);
      return { error: "That file didn't finish uploading" };
    }
    if (
      stored.contentType !== blob.contentType ||
      !acceptsContentType(definition.contentTypes, stored.contentType)
    ) {
      await purgeBlob(blob, dbOrTx);
      return {
        error: `Files must be ${describeContentTypes(definition.contentTypes)}`,
      };
    }
    if (stored.size !== blob.byteSize || stored.size > definition.maxBytes) {
      await purgeBlob(blob, dbOrTx);
      return {
        error: `Files can be at most ${describeBytes(definition.maxBytes)}`,
      };
    }

    return linkBlob({ definition, recordType, recordId, name, blob }, dbOrTx);
  }

  /**
   * Hangs a checked blob on a record: appends it to a `many` attachment (unless
   * full), or replaces and purges what a single one held. A blob that can't be
   * linked is purged.
   */
  async function linkBlob(
    {
      definition,
      recordType,
      recordId,
      name,
      blob,
    }: {
      definition: NonNullable<ReturnType<typeof attachmentDefinition>>;
      recordType: string;
      recordId: string | number;
      name: string;
      blob: {
        id: number;
        key: string;
        filename: string;
        contentType: string;
        byteSize: number;
      };
    },
    dbOrTx: PgDb,
  ): Promise<AttachResult> {
    const record = String(recordId);
    const result = await withPgAdvisoryLock(
      dbOrTx,
      `attachments:${recordType}:${record}:${name}`,
      async (tx) => {
        const sameName = and(
          eq(attachments.recordType, recordType),
          eq(attachments.recordId, record),
          eq(attachments.name, name),
        );
        let position = 0;
        if (definition.many) {
          if ((await tx.$count(attachments, sameName)) >= definition.max) {
            return null;
          }
          const [row] = await tx
            .select({ highest: max(attachments.position) })
            .from(attachments)
            .where(sameName);
          position = (row?.highest ?? -1) + 1;
        } else {
          const replaced = await tx
            .select({ id: blobs.id, key: blobs.key })
            .from(attachments)
            .innerJoin(blobs, eq(blobs.id, attachments.blobId))
            .where(sameName);
          for (const old of replaced) await purgeBlob(old, tx);
        }
        const [row] = await tx
          .insert(attachments)
          .values({
            name,
            recordType,
            recordId: record,
            blobId: blob.id,
            position,
          })
          .returning({ id: attachments.id });
        return row;
      },
    );
    if (!result) {
      await purgeBlob(blob, dbOrTx);
      return {
        error: `There can be at most ${definition.many ? definition.max : 1} ${name}`,
      };
    }
    // The original is shown until any variants exist, so a failure to queue them must not fail the attach
    if (definition.variants !== undefined) {
      await variantsJob
        ?.perform({ blobId: blob.id })
        .catch((error: unknown) => console.error(`Couldn't queue variants for blob ${blob.id}:`, error));
    }
    await onAttached?.({
      blobId: blob.id,
      recordType,
      recordId: record,
      name,
      hasVariants: definition.variants !== undefined,
    })?.catch((error: unknown) => console.error(`onAttached failed for blob ${blob.id}:`, error));
    return {
      attachment: {
        id: result.id,
        url: store.url(blob.key),
        filename: blob.filename,
        contentType: blob.contentType,
        byteSize: blob.byteSize,
        variants: {},
      },
    };
  }

  /**
   * Attaches a file the server itself already put in the bucket (a re-hosted
   * OAuth avatar, an older upload) to a record, making a blob for it. Unlike
   * attachBlob there's no browser to distrust, so the only checks are S3's
   * word on the type and size against what the attachment allows. Returns an
   * error, leaving the stored file alone, if it isn't there or isn't allowed.
   *
   * `allowOversize` skips the size limit, for a file that predates it: the limit
   * is there to stop new uploads, and a member who already has a photo shouldn't
   * lose it because it's bigger than what we'd take today. The type is still
   * checked, and the file still has to have content.
   */
  async function attachStoredObject(
    {
      recordType,
      recordId,
      name,
      key,
      createdById,
      allowOversize = false,
    }: {
      recordType: string;
      recordId: string | number;
      name: string;
      key: string;
      /** Who uploaded it, if known (an older file's uploader isn't recorded). */
      createdById: TId | null;
      allowOversize?: boolean;
    },
    dbOrTx: PgDb = db,
  ): Promise<AttachResult> {
    const definition = attachmentDefinition(definitions, recordType, name);
    if (!definition) return { error: "That can't have files attached" };

    const stored = await store.head(key);
    if (!stored) return { error: "That file isn't in storage" };
    if (!acceptsContentType(definition.contentTypes, stored.contentType)) {
      return {
        error: `Files must be ${describeContentTypes(definition.contentTypes)}`,
      };
    }
    if (
      stored.size < 1 ||
      (!allowOversize && stored.size > definition.maxBytes)
    ) {
      return {
        error: `Files can be at most ${describeBytes(definition.maxBytes)}`,
      };
    }

    const [blob] = await dbOrTx
      .insert(blobs)
      .values({
        key,
        filename: key.split("/").pop()!.slice(0, 255),
        contentType: stored.contentType,
        byteSize: stored.size,
        createdById,
      })
      .returning();
    if (!blob) throw new Error("Inserting the blob returned no row");
    return linkBlob({ definition, recordType, recordId, name, blob }, dbOrTx);
  }

  /**
   * Each record's attachments under `name`, in order, with their URLs and the
   * variants generated so far (`withVariants: false` skips that query for
   * callers that only want the original). A record
   * without any has no entry; keys are the record ids as strings.
   */
  async function getAttachments(
    recordType: string,
    recordIds: (string | number)[],
    name: string,
    dbOrTx: PgReadDb = db,
    { withVariants = true }: { withVariants?: boolean } = {},
  ): Promise<Map<string, Attachment[]>> {
    const byRecord = new Map<string, Attachment[]>();
    if (recordIds.length === 0) return byRecord;

    const rows = await dbOrTx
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
          inArray(attachments.recordId, recordIds.map(String)),
        ),
      )
      .orderBy(asc(attachments.position), asc(attachments.id));
    // One more query for every record's variants, not one per file.
    const variantRows = withVariants
      ? await dbOrTx
          .select({
            blobId: blobVariants.blobId,
            name: blobVariants.name,
            key: blobVariants.key,
          })
          .from(blobVariants)
          .where(
            inArray(
              blobVariants.blobId,
              rows.map((row) => row.blobId),
            ),
          )
      : [];
    const variantsByBlob = new Map<number, Record<string, string>>();
    for (const { blobId, name, key } of variantRows) {
      variantsByBlob.set(blobId, {
        ...variantsByBlob.get(blobId),
        [name]: store.url(key),
      });
    }
    for (const { recordId, key, blobId, ...rest } of rows) {
      byRecord.set(recordId, [
        ...(byRecord.get(recordId) ?? []),
        {
          ...rest,
          url: store.url(key),
          variants: variantsByBlob.get(blobId) ?? {},
        },
      ]);
    }
    return byRecord;
  }

  /**
   * The URL of each record's single-file attachment under `name`, for pages
   * that only need to show it (a photo, a banner). One query for any number of
   * records, so load them for a whole list at once rather than per row. A
   * record without one has no entry; keys are the record ids as strings. With
   * `variant`, the URL of that variant (the original until it's generated).
   */
  async function getAttachmentUrls(
    recordType: string,
    recordIds: (string | number)[],
    name: string,
    dbOrTx: PgReadDb = db,
    variant?: string,
  ): Promise<Map<string, string>> {
    const byRecord = await getAttachments(recordType, recordIds, name, dbOrTx, {
      withVariants: variant !== undefined,
    });
    return new Map(
      [...byRecord].flatMap(([recordId, files]) =>
        files[0]
          ? [
              [
                recordId,
                variant ? variantUrl(files[0], variant) : files[0].url,
              ] as const,
            ]
          : [],
      ),
    );
  }

  /**
   * Removes one of a record's attachments, and its blob and stored file with
   * it. Returns false if the record has no such attachment.
   */
  async function removeAttachment(
    {
      recordType,
      recordId,
      attachmentId,
    }: { recordType: string; recordId: string | number; attachmentId: number },
    dbOrTx: PgDb = db,
  ): Promise<boolean> {
    const [found] = await dbOrTx
      .select({ blobId: blobs.id, key: blobs.key })
      .from(attachments)
      .innerJoin(blobs, eq(blobs.id, attachments.blobId))
      .where(
        and(
          eq(attachments.id, attachmentId),
          eq(attachments.recordType, recordType),
          eq(attachments.recordId, String(recordId)),
        ),
      );
    if (!found) return false;
    await purgeBlob({ id: found.blobId, key: found.key }, dbOrTx);
    return true;
  }

  /**
   * Removes everything attached to a record (or just what's under `name`), and
   * the stored files. Call it when deleting a record: attachments have no
   * foreign key to the record, so nothing cascades.
   */
  async function purgeAttachments(
    recordType: string,
    recordId: string | number,
    dbOrTx: PgDb = db,
    name?: string,
  ): Promise<void> {
    const found = await dbOrTx
      .select({ blobId: blobs.id, key: blobs.key })
      .from(attachments)
      .innerJoin(blobs, eq(blobs.id, attachments.blobId))
      .where(
        and(
          eq(attachments.recordType, recordType),
          eq(attachments.recordId, String(recordId)),
          name === undefined ? undefined : eq(attachments.name, name),
        ),
      );
    for (const { blobId, key } of found) {
      await purgeBlob({ id: blobId, key }, dbOrTx);
    }
  }

  /**
   * Like purgeAttachments, but leaves the stored files for the caller to delete
   * (the keys returned) once its transaction has committed, so a rollback can't
   * leave rows pointing at files that are already gone.
   */
  async function detachAttachments(
    recordType: string,
    recordId: string | number,
    dbOrTx: PgDb,
  ): Promise<string[]> {
    const found = await dbOrTx
      .select({ blobId: blobs.id, key: blobs.key })
      .from(attachments)
      .innerJoin(blobs, eq(blobs.id, attachments.blobId))
      .where(
        and(
          eq(attachments.recordType, recordType),
          eq(attachments.recordId, String(recordId)),
        ),
      );
    const keys: string[] = [];
    for (const { blobId, key } of found) {
      keys.push(...(await deleteBlobRow({ id: blobId, key }, dbOrTx)));
    }
    return keys;
  }

  /**
   * Deletes blobs nothing is attached to that were created before `olderThan`,
   * and their stored files: the leftovers of an upload that was never attached
   * (a closed tab, an abandoned form, a file that failed a check and wasn't
   * retried), since a direct upload makes the blob before the file is even sent.
   * `olderThan` should leave an upload time to finish and a form time to be
   * submitted. Each blob is deleted only if it's still unattached, so one
   * attached since it was found is left alone. At most `limit` at a time, oldest
   * first; the rest wait for the next run. Returns how many were purged.
   */
  async function purgeUnattachedBlobs(
    olderThan: Date,
    dbOrTx: PgDb = db,
    limit = 1000,
  ): Promise<number> {
    const unattached = (blobId: typeof blobs.id) =>
      notExists(
        dbOrTx
          .select({ one: sql`1` })
          .from(attachments)
          .where(eq(attachments.blobId, blobId)),
      );

    const candidates = await dbOrTx
      .select({ id: blobs.id, key: blobs.key })
      .from(blobs)
      .where(and(lt(blobs.createdAt, olderThan), unattached(blobs.id)))
      .orderBy(asc(blobs.createdAt), asc(blobs.id))
      .limit(limit);

    let purged = 0;
    for (const candidate of candidates) {
      const variants = await dbOrTx
        .select({ key: blobVariants.key })
        .from(blobVariants)
        .where(eq(blobVariants.blobId, candidate.id));
      const [deleted] = await dbOrTx
        .delete(blobs)
        .where(and(eq(blobs.id, candidate.id), unattached(blobs.id)))
        .returning({ id: blobs.id });
      if (!deleted) continue;
      for (const key of [candidate.key, ...variants.map((v) => v.key)]) {
        await store.delete(key);
      }
      purged += 1;
    }
    return purged;
  }

  /**
   * Sets the order of a record's attachments under `name` to `orderedIds`,
   * which must name each of them exactly once; if one was added or removed since
   * the page loaded, this throws AttachmentsChangedError rather than guess.
   */
  async function reorderAttachments(
    {
      recordType,
      recordId,
      name,
      orderedIds,
    }: {
      recordType: string;
      recordId: string | number;
      name: string;
      orderedIds: number[];
    },
    dbOrTx: PgDb = db,
  ): Promise<void> {
    const record = String(recordId);
    await withPgAdvisoryLock(
      dbOrTx,
      `attachments:${recordType}:${record}:${name}`,
      async (tx) => {
        const existing = await tx
          .select({ id: attachments.id })
          .from(attachments)
          .where(
            and(
              eq(attachments.recordType, recordType),
              eq(attachments.recordId, record),
              eq(attachments.name, name),
            ),
          );
        const sameSet =
          orderedIds.length === existing.length &&
          new Set(orderedIds).size === orderedIds.length &&
          existing.every((row) => orderedIds.includes(row.id));
        if (!sameSet) throw new AttachmentsChangedError();

        for (const [index, id] of orderedIds.entries()) {
          await tx
            .update(attachments)
            .set({ position: index })
            .where(eq(attachments.id, id));
        }
      },
    );
  }

  return {
    queueVariants,
    createDirectUpload,
    attachBlob,
    attachStoredObject,
    getAttachments,
    getAttachmentUrls,
    removeAttachment,
    purgeAttachments,
    detachAttachments,
    purgeUnattachedBlobs,
    reorderAttachments,
  };
}
