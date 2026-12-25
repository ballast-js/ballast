import { createPgWorkClaims } from "@ballast-js/jobs/pg/claims";
import { eq } from "drizzle-orm";
import { createPgImageVariants } from "../src/pg/images.js";
import { createPgAttachments } from "../src/pg/server.js";
import { db, emptyDb, insertAttachment, insertBlob, insertTestUser } from "./db.js";
import type { Harness } from "./harness.js";
import * as tables from "./schema.js";

export const pgHarness: Harness = {
  createAttachments: (config) => createPgAttachments<string>({ ...config, db, tables }),
  createImageVariants: (config) => createPgImageVariants({ ...config, db, tables }),
  claims: createPgWorkClaims({ db, table: tables.workClaims }),
  empty: emptyDb,
  insertTestUser,
  insertBlob,
  insertAttachment,
  insertVariants: (rows) => db.insert(tables.blobVariants).values([rows].flat()),
  deleteBlob: (id) => db.delete(tables.blobs).where(eq(tables.blobs.id, id)),
  blobs: () => db.select().from(tables.blobs),
  attachments: () => db.select().from(tables.attachments),
  variants: () => db.select().from(tables.blobVariants),
  workClaims: () => db.select().from(tables.workClaims),
};
