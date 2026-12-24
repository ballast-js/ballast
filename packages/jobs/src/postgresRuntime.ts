/**
 * What the `postgresJobs()` plugin loads in the web server, and in a container build's release and worker entries: in
 * production, it provides the producer that sends to the Postgres queue.
 */
import { provideProducer } from "./defaultProducer.js";
import { installPostgresQueue, postgresProducer, type InstallPostgresQueueOptions, type PostgresOptions } from "./postgres.js";

export default function postgresJobsRuntime(poolConfig?: PostgresOptions["poolConfig"]) {
  // In development there's a database but usually no worker, so jobs run in-process as they otherwise would
  if (process.env["NODE_ENV"] === "production") provideProducer(postgresProducer({ poolConfig }));
  // Nothing about the server is changed
  return {};
}

/** The release step a container build generates for `postgresJobs()` */
export function postgresQueueRelease(options?: InstallPostgresQueueOptions) {
  return () => installPostgresQueue(options);
}
