/**
 * What plugins need from wherever an app is deployed, as plain data. A plugin says what it needs, and a deploy target
 * (`sstAppInfra`, for SST on AWS, or `ballast-container`, for a plain Node container) decides how to provide it.
 *
 * **Internal:** this may change in any release, until a second target has shown that it's right.
 */

/**
 * The source of a Lambda handler for the target to write: `export const handler = <expression>`, after the imports. A
 * module starting with `.` is from the app's root.
 */
export type HandlerSource = {
  /** Without `names`, the module is imported for what it does when loaded */
  imports: { names?: string; from: string }[];
  expression: string;
  /**
   * `expression` uses `ballastErrors`: the app's error reporter, as a plugin's `lambda` transforms give it, or
   * `undefined` when none does
   */
  usesErrors?: boolean;
};

/**
 * When something runs: at an interval, or at the times of a cron expression. The expression is the usual five fields
 * (minute, hour, day of the month, month, day of the week from 0 for Sunday), in UTC. It can't restrict both kinds of day.
 */
export type SweepSchedule =
  | { every: `${number} ${"minute" | "hour" | "day"}${"" | "s"}`; cron?: never }
  | { cron: string; every?: never };

export type SweepSchedules = Record<string, SweepSchedule>;

/** Something that runs during a deploy, before any new code goes live, such as a migration */
export type ReleaseTaskNeed = {
  kind: "releaseTask";
  /** What its infrastructure is named from. Changing it replaces what's deployed. */
  name: string;
  /** The name of its handler's file */
  handlerFile: string;
  /** A function that does the task, for a target that runs it in Lambda */
  lambda: HandlerSource;
  /** The same, for a target that runs it in a Node process. Secrets come from the environment there. */
  node: HandlerSource;
  /** A directory, from the app's root, that it reads at run time */
  directory: string;
};

/** A queue, and something that runs what's put on it */
export type QueueConsumerNeed = {
  kind: "queueConsumer";
  /** The name of its handler's file */
  handlerFile: string;
  /** The plugin's setting that's given the queue's URL, if the target makes a queue that has one */
  urlSetting?: string;
  /** The app's `jobModules` are imported as well as these */
  /** For a target that gives a Lambda its messages: the Lambda's handler. A queue without one can't run on Lambda. */
  lambda?: HandlerSource;
  /** For a long-running process: what has to run before new code goes live, such as creating the queue */
  release?: HandlerSource;
  /** For a long-running process: a `JobWorker`, from `@ballast-js/jobs` */
  node: HandlerSource;
  /** How long a job may run before it's considered failed. 1 by default. */
  timeoutMinutes?: number;
  /** The most jobs each consumer (a Lambda, or a process) runs at once. 10 by default. */
  concurrency?: number;
};

export type SchedulesNeed = {
  kind: "schedules";
  schedules: SweepSchedules;
  /** The directory holding a `<name>.ts` per schedule, each exporting `handler`. It's from the app's root. */
  handlerDir: string;
};

/** A package that has to be installed for the platform it runs on, rather than bundled */
export type NativePackageNeed = {
  kind: "nativePackage";
  package: string;
  /** Needed where jobs run, which is the web server when there's no queue */
  usedBy: "jobs";
};

/**
 * A lock that processes share, for a target where more than one could run the same sweep. A target whose scheduler runs
 * each sweep once has no use for it.
 */
export type LockNeed = {
  kind: "lock";
  /**
   * A `(key, run) => Promise<boolean>`: it runs `run` while holding the lock on `key`, and resolves to `false`, without
   * running it, when something else holds it
   */
  node: HandlerSource;
};

export type Need = ReleaseTaskNeed | QueueConsumerNeed | SchedulesNeed | NativePackageNeed | LockNeed;
