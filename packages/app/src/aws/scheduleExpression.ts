/**
 * Translates a sweep's schedule into EventBridge's syntax. Its cron differs from the usual one: it has a sixth field (the
 * year), wants a `?` for whichever day field it should ignore, and numbers the days of the week from 1 (Sunday).
 */
import { CronExpressionParser } from "cron-parser";
import type { SweepSchedule } from "@ballast-js/core/needs";

const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const NAMES = /jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|sun|mon|tue|wed|thu|fri|sat/gi;

/** The `rate(...)` or `cron(...)` expression for a sweep's schedule. Throws, naming the sweep, if there isn't one. */
export function awsSchedule(sweepName: string, schedule: SweepSchedule): `rate(${string})` | `cron(${string})` {
  const fail = (reason: string) => new Error(`Sweep "${sweepName}" has a schedule that can't be used: ${reason}`);
  // Checked here too, as SST doesn't type-check `sst.config.ts`
  const { every, cron } = (typeof schedule === "object" ? schedule : {}) as { every?: unknown; cron?: unknown };
  if ((typeof every === "string") === (typeof cron === "string")) {
    throw fail(`give it as { every: "5 minutes" } or { cron: "0 14 * * 1" }, not ${JSON.stringify(schedule)}`);
  }

  if (typeof every === "string") {
    const [, count, unit] = /^([1-9]\d*) (minute|hour|day)s?$/.exec(every) ?? [];
    if (!count) throw fail(`"${every}" isn't a whole number of minutes, hours or days`);
    return `rate(${count} ${unit}${count === "1" ? "" : "s"})`;
  }

  const expression = (cron as string).trim();
  const fields = expression.split(/\s+/);
  // The parser also takes seconds, shorthands like `@daily`, and `L` and `#`, which EventBridge doesn't read the same way
  if (fields.length !== 5 || !fields.every((field) => /^[\d*,/-]+$/.test(field.replace(NAMES, "0")))) {
    throw fail(`"${expression}" isn't five fields of numbers, names, "*", ",", "-" and "/"`);
  }
  let parsed;
  try {
    parsed = CronExpressionParser.parse(expression).fields;
  } catch (error) {
    throw fail(`"${expression}": ${(error as Error).message}`);
  }

  // As in cron, a day field is restricted unless it's "*"
  const [, , dayOfMonth, , dayOfWeek] = fields;
  if (dayOfMonth !== "*" && dayOfWeek !== "*") {
    throw fail(`"${expression}" restricts both the day of the month and the day of the week, which AWS can't express`);
  }

  const minutes = list(parsed.minute.values as number[], 60);
  const hours = list(parsed.hour.values as number[], 24);
  const months = list(parsed.month.values as number[], 12);
  // Sunday can be written as 0 or 7
  const weekdays = (parsed.dayOfWeek.values as number[]).map((day) => (day % 7) + 1);
  const days =
    dayOfWeek === "*"
      ? `${list(parsed.dayOfMonth.values as number[], 31)} ${months} ?`
      : `? ${months} ${list(weekdays, 7, (day) => WEEKDAYS[day - 1]!)}`;
  return `cron(${minutes} ${hours} ${days} *)`;
}

/** The values of a field: `*` for all `size` of them, and otherwise a list, with runs written as ranges to keep it short */
function list(values: number[], size: number, name: (value: number) => string = String) {
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  if (sorted.length === size) return "*";
  const runs: [number, number][] = [];
  for (const value of sorted) {
    const run = runs.at(-1);
    if (run && value === run[1] + 1) run[1] = value;
    else runs.push([value, value]);
  }
  return runs
    .flatMap(([from, to]) => {
      if (to - from >= 2) return [`${name(from)}-${name(to)}`];
      return from === to ? [name(from)] : [name(from), name(to)];
    })
    .join(",");
}
