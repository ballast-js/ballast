import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { databaseUrl } from "./databaseUrl.js";

export const pool = new Pool({ connectionString: databaseUrl().toString(), max: 4 });
export const db = drizzle({ client: pool });

export const emptyDb = () => db.execute(sql`truncate work_claims restart identity`);
