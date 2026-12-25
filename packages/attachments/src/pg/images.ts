/** Image variants and metadata removal, run in a background job */
import { createImageVariantsFrom, type ImagesConfigFor } from "../variants.js";
import type { PgAttachmentTables } from "./drizzle.js";
import { pgAttachmentQueries, type PgDb } from "./server.js";

export type PgImagesConfig = ImagesConfigFor<PgDb> & { tables: PgAttachmentTables };

export function createPgImageVariants({ tables, ...config }: PgImagesConfig) {
  return createImageVariantsFrom(pgAttachmentQueries(tables), config);
}
