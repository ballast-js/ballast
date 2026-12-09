import { pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const widgets = pgTable("widgets", {
  id: serial().primaryKey(),
  name: text().notNull().unique(),
  createdAt: timestamp().notNull().defaultNow(),
});
