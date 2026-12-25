import { Pool, type PoolConfig } from "pg";
import { PG_UTC_OPTIONS } from "./options.js";

export type CreatePgPoolOptions = PoolConfig & {
  /** A connection that was sitting idle in the pool broke. Defaults to `console.error`. */
  onError?: (error: Error) => void;
};

/**
 * A `pg` pool with settings that suit Lambda. Any `PoolConfig` setting can be passed, and replaces the default:
 *
 * - `max: 3`, since every execution environment holds its own pool
 * - `idleTimeoutMillis` of 5 minutes, so that a warm environment reuses its connections
 * - `allowExitOnIdle`, so that those idle connections don't keep a process running that has otherwise finished
 *
 * Sessions run in UTC (see `PG_UTC_OPTIONS`). `options` of your own are added after it, rather than replacing it.
 *
 * It also listens for the pool's `error` event, without which a dropped idle connection would crash the process.
 *
 * ```ts
 * const db = drizzle({ client: createPgPool({ connectionString: env.DATABASE_URL }), schema });
 * ```
 */
export function createPgPool({ onError, max, idleTimeoutMillis, allowExitOnIdle, options, ...config }: CreatePgPoolOptions = {}): Pool {
  const pool = new Pool({
    ...config,
    max: max ?? 3,
    idleTimeoutMillis: idleTimeoutMillis ?? 5 * 60 * 1000,
    allowExitOnIdle: allowExitOnIdle ?? true,
    options: options ? `${PG_UTC_OPTIONS.options} ${options}` : PG_UTC_OPTIONS.options,
  });
  pool.on("error", onError ?? ((error) => console.error("An idle database connection failed:", error)));
  return pool;
}
