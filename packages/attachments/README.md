# @ballast-js/attachments

Files attached to records, in the style of ActiveStorage, for Postgres with drizzle and S3. The browser uploads
straight to the bucket; the server checks what arrived before attaching it. The package keeps the files and their
bookkeeping; who may change a record, the routes and the pages are the app's.

## Set up

Declare what each kind of record accepts. This module is safe to import in the browser.

```ts
import { defineAttachments, IMAGE_CONTENT_TYPES } from "@ballast-js/attachments";

export const definitions = defineAttachments({
  classified_ad: {
    photos: {
      many: true,
      max: 4,
      contentTypes: IMAGE_CONTENT_TYPES,
      maxBytes: 5 * 1024 * 1024,
      variants: { thumb: { width: 240, height: 240, fit: "cover" } },
    },
  },
});
```

Add the tables to your schema, passing the column for who uploaded a file, then generate a migration:

```ts
export const { blobs, attachments, blobVariants } = attachmentTables(
  text("created_by_id").references(() => user.id, { onDelete: "set null" }),
);
```

Then bind it all together on the server:

```ts
import { s3Store } from "@ballast-js/attachments/s3";
import { createAttachments } from "@ballast-js/attachments/server";

export const files = createAttachments<string>({
  db,
  tables: { blobs, attachments, blobVariants },
  definitions,
  store: s3Store({ bucket, region }),
  onAttached: async ({ blobId, hasVariants }) => {
    if (hasVariants) await generateVariantsJob.perform({ blobId });
  },
});
```

The bucket's objects must be publicly readable, and its CORS rules must allow `PUT` with `Content-Type`.

## Upload and attach

1. A route calls `files.createDirectUpload({ filename, contentType, byteSize, createdById })` for the signed-in user
   and returns the result as JSON.
2. The browser calls `directUpload(file, { endpoint, onProgress })` from `./client`, which gives back a blob id.
3. The form's action checks the user may change the record, then calls
   `files.attachBlob({ recordType, recordId, name, blobId, actorId })`.

`attachBlob` only attaches a file its own uploader sent, of the declared type and size. It returns `{ error }` with a
message fit to show.

## Downloads

For files that aren't images, such as a project's downloads:

```ts
project: { files: { many: true, max: 20, contentTypes: "any", maxBytes: 500 * 1024 * 1024 } },
```

`contentTypes: "any"` takes every type, and a file the browser couldn't type is stored as `application/octet-stream`.
`createDirectUpload` also takes two options for a single upload:

- `download: true` signs a `Content-Disposition` into the upload, so browsers save the file under its real name.
- `publicRead: true` makes the object readable by anyone, for a bucket whose objects aren't public by default.

The result carries `headers`: what the PUT has to send, exactly as given, because they're part of what was signed.
`directUpload` from `./client` sends them for you. A store's `presignUpload` returns either a bare URL or
`{ url, headers }`.

`prepareImageUpload` from `./client/images` converts HEIC photos to JPEG first. It needs `heic-to`.

## Read, reorder, remove

`getAttachments`, `getAttachmentUrls`, `reorderAttachments`, `removeAttachment`, `purgeAttachments` and
`detachAttachments` are on the same object. Records have no foreign key to their attachments, so call
`purgeAttachments` when you delete a record.

Run `files.purgeUnattachedBlobs(olderThan)` daily to delete uploads that were never attached.

## Image variants

In a background job:

```ts
import { createImageVariants } from "@ballast-js/attachments/images";

const { generateVariants } = createImageVariants({ db, tables, definitions, store });
await generateVariants(blobId);
```

It also strips EXIF, XMP and IPTC data, including GPS location, from the original. It needs `sharp`, installed only
where the job runs. Run one job at a time per blob.

In a [Ballast app](../app/README.md), the `images()` plugin has `appInfra` install `sharp` in the function that makes the
variants: the jobs consumer if the app has jobs, and the web function otherwise.

```ts
// ballast.config.ts
import { images } from "@ballast-js/attachments/plugin";

export default defineBallast({ manifest, plugins: [images()] });
```

## Testing

`memoryStore()` from `./testing` is a store that keeps files in memory, with `upload(key, { contentType, size })` to
stand in for the browser.
