// What an app's server build looks like to Vite: drizzle's node-postgres driver, which is what imports pg.
import { drizzle } from "drizzle-orm/node-postgres";

export const db = drizzle({ connection: { host: "localhost", database: "unused" } });
