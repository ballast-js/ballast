import { randomUUID } from "node:crypto";

export type StoredObjectInfo = { contentType: string; size: number };

/** Where the files' bytes live. `s3Store` from `./s3` is the real one, `memoryStore` from `./testing` the fake. */
export type FileStore = {
  /** The public URL of an object */
  url(key: string): string;
  /** The key of one of this store's own URLs; null for any other URL */
  keyFromUrl(url: string): string | null;
  /** A URL to PUT exactly `byteSize` bytes of `contentType` to */
  presignUpload(file: { key: string; contentType: string; byteSize: number }): Promise<string>;
  /** Null if there's nothing there */
  head(key: string): Promise<StoredObjectInfo | null>;
  get(key: string): Promise<Buffer>;
  put(object: { key: string; body: Buffer; contentType: string }): Promise<void>;
  /** Best effort: the database no longer refers to the file, so a failure is logged, not thrown */
  delete(key: string): Promise<void>;
  /** Every object under `prefix`. For housekeeping, not for a request. */
  list(prefix: string): Promise<{ key: string; lastModified: Date }[]>;
};

/** A fresh key for an upload, keeping the filename's extension */
export function newUploadKey(filename: string): string {
  const extension = filename.match(/\.([a-zA-Z0-9]+)$/)?.[1]?.toLowerCase() ?? "bin";
  return `uploads/${randomUUID()}.${extension}`;
}

/** `uploads/<id>.jpg` -> `variants/<id>/<name>.webp` */
export function variantKey(blobKey: string, name: string, extension = "webp"): string {
  const base = (blobKey.split("/").pop() ?? blobKey).replace(/\.[^.]*$/, "");
  return `variants/${base}/${name}.${extension}`;
}
