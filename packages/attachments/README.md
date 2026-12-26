# @ballast-js/attachments

Files attached to records, in the style of ActiveStorage, for Postgres or SQLite with drizzle, and S3. The browser uploads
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
export const { blobs, attachments, blobVariants } = pgAttachmentTables(
  text("created_by_id").references(() => user.id, { onDelete: "set null" }),
);
```

Then bind it all together on the server:

```ts
import { s3Store } from "@ballast-js/attachments/s3";
import { createPgAttachments } from "@ballast-js/attachments/pg/server";

export const files = createPgAttachments<string>({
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

### A CDN, or another S3-compatible service

`publicBaseUrl` is where files are served from, if that isn't the bucket itself, such as a CDN or your own domain:

```ts
s3Store({ bucket, region, publicBaseUrl: "https://files.example.com" });
```

For a service that speaks the S3 API, give its `endpoint` too, which then needs a `publicBaseUrl`:

```ts
// Cloudflare R2, which has no ACLs
s3Store({
  bucket,
  region: "auto",
  endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
  publicBaseUrl: "https://files.example.com",
  acls: false,
});

// A self-hosted service, which usually needs path-style URLs
s3Store({
  bucket,
  region: "us-east-1",
  endpoint: "http://localhost:9000",
  forcePathStyle: true,
  publicBaseUrl: `http://localhost:9000/${bucket}`,
});
```

The credentials come from where the AWS SDK looks for them, such as `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`.
With `acls: false`, an upload that asks to be `publicRead` is refused, so make the bucket itself public.

`url` and `keyFromUrl` only know the current `publicBaseUrl`. If your app saves full URLs anywhere, changing it means
`keyFromUrl` no longer recognizes the ones saved before.

The bucket, its CORS rules and the credentials are yours to set up.

## SQLite

Through [libSQL](../database/README.md#sqlite-with-libsql), import from `libsql/` in place of `pg/`, here and below:

| Postgres | SQLite |
| --- | --- |
| `@ballast-js/attachments/pg/drizzle`, `pgAttachmentTables` | `@ballast-js/attachments/libsql/drizzle`, `libsqlAttachmentTables` |
| `@ballast-js/attachments/pg/server`, `createPgAttachments` | `@ballast-js/attachments/libsql/server`, `createLibsqlAttachments` |
| `@ballast-js/attachments/pg/images`, `createPgImageVariants` | `@ballast-js/attachments/libsql/images`, `createLibsqlImageVariants` |
| `createPgWorkClaims`, for variants | `createLibsqlWorkClaims` |

The uploader's column is a SQLite one, such as `text("created_by_id").references(() => user.id, { onDelete: "set null" })`
from `drizzle-orm/sqlite-core`. Deleting a blob's row relies on foreign keys being enforced, as libSQL does by default.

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

Variants are made in a background job. With [`@ballast-js/jobs`](../jobs/README.md), `createPgAttachments` defines it:

```ts
export const files = createPgAttachments<string>({
  db,
  tables: { blobs, attachments, blobVariants },
  definitions,
  store,
  variants: { queue: jobs, claims: workClaims }, // createJobQueue(...) and createPgWorkClaims(...)
});
```

Attaching a file that has variants queues the job, and `files.queueVariants(blobId)` queues it again, for a backfill.
A claim keeps two runs off the same file; `leaseMs` (default 2 minutes) has to be longer than the consumer's timeout.
Call `createPgAttachments` once per queue, since job names have to be unique. The consumer has to import the module that
calls it: in a Ballast app, name it in `images({ attachments })`.

Without that, call it from a job of your own, queued from `onAttached`:

```ts
import { createPgImageVariants } from "@ballast-js/attachments/pg/images";

const { generateVariants } = createPgImageVariants({ db, tables, definitions, store });
await generateVariants(blobId);
```

It also strips EXIF, XMP and IPTC data, including GPS location, from the original. It needs `sharp`, installed only
where the job runs. Run one job at a time per blob (`variants` sees to that).

In a [Ballast app](../app/README.md), the `images()` plugin has `sstAppInfra` install `sharp` in the function that makes the
variants: the jobs consumer if the app has jobs, and the web function otherwise. `attachments` names the module that
calls `createPgAttachments` with `variants`, so the generated consumer imports it.

```ts
// ballast.config.ts
import { images } from "@ballast-js/attachments/plugin";

export default defineBallast({
  manifest,
  plugins: [sqsJobs({ queue: "./app/jobs" }), images({ attachments: "./app/lib/attachments.server" })],
});
```

## Testing

`memoryStore()` from `./testing` is a store that keeps files in memory, with `upload(key, { contentType, size })` to
stand in for the browser.

For the browser's side, `fakeDirectUploads()` from `./client/testing` fakes what `directUpload()` talks to, so that
component tests run the real function, with nothing to mock. It needs Vitest:

```ts
import { fakeDirectUploads } from "@ballast-js/attachments/client/testing";

afterEach(() => vi.unstubAllGlobals()); // or set Vitest's `unstubGlobals`

const uploads = fakeDirectUploads(); // { endpoint } if you give directUpload() one
await user.upload(input, file);
expect(uploads.files).toEqual([file]);
```

- `uploads.uploaded` pairs each file with the blob id it got, counting from 1.
- `uploads.failNextStart(message)` has the endpoint refuse the next upload, and `uploads.failNextPut()` fails sending it.
- `uploads.holdNext()` keeps the next file sending, to check what a component shows meanwhile:

  ```ts
  const held = uploads.holdNext();
  await user.upload(input, file);
  await held.progress(0.5);
  expect(await screen.findByText("50%")).toBeVisible();
  await held.finish(); // or held.fail()
  ```

`prepareImageUpload()` needs no fake, except for HEIC files, which need a real canvas.
