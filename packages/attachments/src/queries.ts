/** The statements attachments need, which each database writes for itself */

export type BlobFile = { id: number; key: string };

export type Blob = BlobFile & {
  filename: string;
  contentType: string;
  byteSize: number;
  metadata: Record<string, unknown>;
};

export type NewBlob = {
  key: string;
  filename: string;
  contentType: string;
  byteSize: number;
  createdById: string | number | null;
};

export type NewVariant = {
  blobId: number;
  name: string;
  key: string;
  contentType: string;
  byteSize: number;
  width: number;
  height: number;
};

/** One of a record's attachments under a name, or all of them without one */
export type RecordRef = { recordType: string; recordId: string; name?: string };

export type AttachmentQueries<TDb, TReadDb> = {
  insertBlob(values: NewBlob, db: TDb): Promise<Blob | undefined>;
  /** The blob, if this user uploaded it */
  findUpload(blobId: number, createdById: string | number, db: TDb): Promise<Blob | undefined>;
  isAttached(blobId: number, db: TDb): Promise<boolean>;
  /** Deletes the row, and by cascade its attachment and variants */
  deleteBlob(blobId: number, db: TDb): Promise<void>;
  /** Deletes the row only if nothing is attached to it, and says whether it did */
  deleteUnattachedBlob(blobId: number, db: TDb): Promise<boolean>;
  findUnattachedBlobs(olderThan: Date, limit: number, db: TDb): Promise<BlobFile[]>;

  /**
   * Runs `fn` in a transaction, after which no other run of `fn` for the same key can have interleaved with it: what it
   * read is still so when it writes.
   */
  withLock<T>(db: TDb, key: string, fn: (tx: TDb) => Promise<T>): Promise<T>;

  countAttachments(record: RecordRef, db: TDb): Promise<number>;
  highestPosition(record: RecordRef, db: TDb): Promise<number | null>;
  insertAttachment(
    values: { recordType: string; recordId: string; name: string; blobId: number; position: number },
    db: TDb,
  ): Promise<{ id: number } | undefined>;
  attachedBlobs(record: RecordRef & { attachmentId?: number }, db: TDb): Promise<BlobFile[]>;
  attachmentIds(record: RecordRef, db: TDb): Promise<number[]>;
  setPosition(attachmentId: number, position: number, db: TDb): Promise<void>;

  /** The records' attachments under `name`, by position and then age */
  listAttachments(
    recordType: string,
    recordIds: string[],
    name: string,
    db: TReadDb,
  ): Promise<
    { id: number; blobId: number; recordId: string; key: string; filename: string; contentType: string; byteSize: number }[]
  >;
  listVariants(blobIds: number[], db: TReadDb): Promise<{ blobId: number; name: string; key: string }[]>;

  variantKeys(blobId: number, db: TDb): Promise<string[]>;
  variantNames(blobId: number, db: TDb): Promise<string[]>;
  /** The blob and what it's attached to, if it is */
  findAttachedBlob(blobId: number, db: TDb): Promise<{ blob: Blob; recordType: string; name: string } | undefined>;
  updateBlob(blobId: number, values: { byteSize: number; metadata: Record<string, unknown> }, db: TDb): Promise<void>;
  insertVariant(values: NewVariant, db: TDb): Promise<void>;
};
