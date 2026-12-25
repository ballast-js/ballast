/** What both databases' `server` modules export besides their own */
export { AttachmentsChangedError, type Attachment, type AttachResult, type AttachedFile } from "./attachments.js";
export type { VariantsClaims, VariantsOptions, VariantsQueue } from "./variants-job.js";
export {
  downloadDisposition,
  newUploadKey,
  variantKey,
  type FileStore,
  type PresignRequest,
  type PresignedUpload,
  type StoredObjectInfo,
} from "./store.js";
