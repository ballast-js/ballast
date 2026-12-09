import { createContext, type RouterContext } from "react-router";

/**
 * The context an app's routes read their database handle from. Give it a `ReadDb` as the default (the app's real
 * database, typed down to reads) so no middleware has to populate it; a test or caller can still `context.set` a
 * different handle.
 *
 * ```ts
 * export const readDbContext = createReadDbContext<ReadDb>(db);
 * // in a loader: const db = context.get(readDbContext);
 * ```
 *
 * Pair it with a lint rule that bans routes from importing the database client, or the type alone won't stop a write.
 */
export function createReadDbContext<TReadDb>(
  defaultValue: TReadDb,
): RouterContext<TReadDb> {
  return createContext<TReadDb>(defaultValue);
}
