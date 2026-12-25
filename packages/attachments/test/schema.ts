import { pgWorkClaimsTable } from "@ballast-js/jobs/pg/claims";
import { pgTable, text } from "drizzle-orm/pg-core";
import { pgAttachmentTables } from "../src/pg/drizzle.js";

export const users = pgTable("users", { id: text("id").primaryKey() });

export const { blobs, attachments, blobVariants } = pgAttachmentTables(
  text("created_by_id").references(() => users.id, { onDelete: "set null" }),
);

export const workClaims = pgWorkClaimsTable();
