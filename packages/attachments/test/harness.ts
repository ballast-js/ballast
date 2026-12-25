import type { createAttachmentsFrom, AttachmentsConfigFor } from "../src/attachments.js";
import type { createImageVariantsFrom, ImagesConfigFor } from "../src/variants.js";
import type { VariantsClaims } from "../src/variants-job.js";

export type BlobRow = {
  id: number;
  key: string;
  filename: string;
  contentType: string;
  byteSize: number;
  metadata: Record<string, unknown>;
  createdById: string | null;
  createdAt: Date;
};
export type AttachmentRow = { id: number; recordType: string; recordId: string; name: string; blobId: number; position: number };
export type VariantRow = {
  blobId: number;
  name: string;
  key: string;
  contentType: string;
  byteSize: number;
  width: number;
  height: number;
};

/** What the tests need from a database */
export type Harness = {
  createAttachments: (
    config: Omit<AttachmentsConfigFor<never>, "db">,
  ) => ReturnType<typeof createAttachmentsFrom<string, never, never>>;
  createImageVariants: (config: Omit<ImagesConfigFor<never>, "db">) => ReturnType<typeof createImageVariantsFrom<never, never>>;
  claims: VariantsClaims & {
    claimWork: (scope: string, keys: string[], options: { now: Date; leaseMs: number | null }) => Promise<string[]>;
  };
  empty: () => Promise<unknown>;
  insertTestUser: () => Promise<string>;
  insertBlob: (createdById: string, overrides?: Partial<BlobRow>) => Promise<BlobRow>;
  insertAttachment: (attachment: {
    recordType: string;
    recordId: string | number;
    name: string;
    createdById: string;
    position?: number;
    blob?: Partial<BlobRow>;
  }) => Promise<AttachmentRow & { blob: BlobRow }>;
  insertVariants: (rows: VariantRow | VariantRow[]) => Promise<unknown>;
  deleteBlob: (id: number) => Promise<unknown>;
  blobs: () => Promise<BlobRow[]>;
  attachments: () => Promise<AttachmentRow[]>;
  variants: () => Promise<VariantRow[]>;
  workClaims: () => Promise<unknown[]>;
};
