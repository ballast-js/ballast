/**
 * Every Postgres session an app opens should run in UTC, whatever the server's default is. `timestamp` (without time
 * zone) columns store a naive wall-clock value in the session's timezone, but node-postgres always parses them back as
 * UTC, so a session that isn't UTC silently shifts every timestamp by its offset. Pass this to every `Pool` and
 * `Client` so no app depends on the server's default matching.
 */
export const PG_UTC_OPTIONS = { options: "-c timezone=UTC" } as const;
