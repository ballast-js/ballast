/** What a container build's worker entry runs: the queue's consumer and the sweeps, in one long-running process */
import type { SweepSchedule } from "@ballast-js/core/needs";
import { CronExpressionParser } from "cron-parser";

export type WorkerSweep = { name: string; schedule: SweepSchedule; run: () => Promise<unknown> };

/** Runs `run` while holding the lock on `key`, unless something else holds it. Resolves to whether it ran. */
export type WorkerLock = (key: string, run: () => Promise<void>) => Promise<boolean>;

export type WorkerOptions = {
  /** `JobWorker`s, from `@ballast-js/jobs` */
  consumers?: { start: () => Promise<void>; stop: () => Promise<void> }[];
  sweeps?: WorkerSweep[];
  /** Stops other workers running a sweep while this one does. Without it, each worker runs every sweep. */
  lock?: WorkerLock;
  /** The signals that stop the worker. Defaults to `SIGTERM` and `SIGINT`. */
  signals?: NodeJS.Signals[];
};

const UNIT_MS = { minute: 60_000, hour: 3_600_000, day: 86_400_000 };

/** The longest `setTimeout` can wait */
const MAX_DELAY_MS = 2 ** 31 - 1;

/**
 * When a sweep next runs after `now`. An interval counts from the Unix epoch rather than from when the worker started,
 * so that every worker agrees on the times.
 */
export function nextRun({ every, cron }: SweepSchedule, now: Date): Date {
  if (cron !== undefined) return CronExpressionParser.parse(cron, { currentDate: now, tz: "UTC" }).next().toDate();
  const [count, unit] = every!.split(" ");
  const interval = Number(count) * UNIT_MS[unit!.replace(/s$/, "") as keyof typeof UNIT_MS];
  return new Date((Math.floor(now.getTime() / interval) + 1) * interval);
}

/** Starts the worker, and gives back what stops it: once the jobs and sweeps already running have finished */
export async function runWorker({
  consumers = [],
  sweeps = [],
  lock,
  signals = ["SIGTERM", "SIGINT"],
}: WorkerOptions) {
  let stopped = false;
  const timers = new Map<string, NodeJS.Timeout>();
  const running = new Set<Promise<void>>();

  async function runSweep({ name, run }: WorkerSweep) {
    const sweep = async () => void (await run());
    try {
      if (!lock) return await sweep();
      if (!(await lock(`ballast:sweep:${name}`, sweep))) {
        console.log(`Sweep "${name}" is running elsewhere, so it's skipped here`);
      }
    } catch (error) {
      // The sweep's own reporting has had it by now. It runs again at its next time.
      console.error(`Sweep "${name}" failed:`, error);
    }
  }

  // The next run is scheduled once this one finishes, so a sweep never overlaps itself here
  function schedule(sweep: WorkerSweep, at = nextRun(sweep.schedule, new Date())) {
    if (stopped) return;
    const delay = at.getTime() - Date.now();
    timers.set(
      sweep.name,
      setTimeout(
        () => {
          if (Date.now() < at.getTime()) return schedule(sweep, at);
          const run = runSweep(sweep).finally(() => {
            running.delete(run);
            schedule(sweep);
          });
          running.add(run);
        },
        Math.min(Math.max(delay, 0), MAX_DELAY_MS),
      ),
    );
  }

  let stopping: Promise<void> | undefined;
  const stop = () =>
    (stopping ??= (async () => {
      stopped = true;
      for (const timer of timers.values()) clearTimeout(timer);
      for (const signal of signals) process.removeListener(signal, onSignal);
      await Promise.all([...consumers.map((consumer) => consumer.stop()), ...running]);
    })());
  function onSignal() {
    console.log("Stopping the worker once what's running has finished");
    void stop();
  }

  await Promise.all(consumers.map((consumer) => consumer.start()));
  for (const sweep of sweeps) schedule(sweep);
  for (const signal of signals) process.on(signal, onSignal);
  console.log(`Worker started with ${consumers.length} queue consumer(s) and ${sweeps.length} sweep(s)`);

  return { stop };
}
