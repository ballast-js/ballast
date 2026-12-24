/**
 * What the `pgBossJobs()` plugin loads in the web server, and in a container build's release and worker entries: in
 * production, it provides the producer that sends to the pg-boss queue.
 */
import { provideProducer } from "./defaultProducer.js";
import { installPgBossQueue, pgBossProducer, type InstallPgBossQueueOptions, type PgBossOptions } from "./pgBoss.js";

export default function pgBossJobsRuntime(poolConfig?: PgBossOptions["poolConfig"]) {
  // In development there's a database but usually no worker, so jobs run in-process as they otherwise would
  if (process.env["NODE_ENV"] === "production") provideProducer(pgBossProducer({ poolConfig }));
  // Nothing about the server is changed
  return {};
}

/** The release step a container build generates for `pgBossJobs()` */
export function pgBossQueueRelease(options?: InstallPgBossQueueOptions) {
  return () => installPgBossQueue(options);
}
