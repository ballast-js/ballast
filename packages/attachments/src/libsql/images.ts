/** Image variants and metadata removal, run in a background job */
import { createImageVariantsFrom, type ImagesConfigFor } from "../variants.js";
import type { LibsqlAttachmentTables } from "./drizzle.js";
import { libsqlAttachmentQueries, type LibsqlDb } from "./server.js";

export type LibsqlImagesConfig = ImagesConfigFor<LibsqlDb> & { tables: LibsqlAttachmentTables };

export function createLibsqlImageVariants({ tables, ...config }: LibsqlImagesConfig) {
  return createImageVariantsFrom(libsqlAttachmentQueries(tables), config);
}
