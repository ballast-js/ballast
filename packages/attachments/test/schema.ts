import { workClaimsTable } from "@ballast-js/jobs/claims";
import { pgTable, text } from "drizzle-orm/pg-core";
import { attachmentTables } from "../src/drizzle.js";

export const users = pgTable("users", { id: text("id").primaryKey() });

export const { blobs, attachments, blobVariants } = attachmentTables(
  text("created_by_id").references(() => users.id, { onDelete: "set null" }),
);

export const workClaims = workClaimsTable();
