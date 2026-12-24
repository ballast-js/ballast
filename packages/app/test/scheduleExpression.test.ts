import { describe, expect, it } from "vitest";
import type { SweepSchedule } from "@ballast-js/core/needs";
import { awsSchedule } from "../src/aws/scheduleExpression.js";

const cron = (expression: string) => awsSchedule("digest", { cron: expression });

describe("awsSchedule", () => {
  it.each([
    ["1 minute", "rate(1 minute)"],
    ["5 minutes", "rate(5 minutes)"],
    ["1 hours", "rate(1 hour)"],
    ["2 day", "rate(2 days)"],
  ] as const)("makes a rate of every %s", (every, expected) => {
    expect(awsSchedule("digest", { every })).toBe(expected);
  });

  it.each([
    ["* * * * *", "cron(* * * * ? *)"],
    ["0 14 * * *", "cron(0 14 * * ? *)"],
    ["30 2 1 * *", "cron(30 2 1 * ? *)"],
    ["0 0 1,15 jan,JUL *", "cron(0 0 1,15 1,7 ? *)"],
    ["*/15 9-17 * * *", "cron(0,15,30,45 9-17 * * ? *)"],
    ["5 0 */10 * *", "cron(5 0 1,11,21,31 * ? *)"],
  ])("translates %s", (expression, expected) => {
    expect(cron(expression)).toBe(expected);
  });

  it.each([
    ["0", "SUN"],
    ["7", "SUN"],
    ["1", "MON"],
    ["6", "SAT"],
    ["mon-fri", "MON-FRI"],
    ["1,3,5", "MON,WED,FRI"],
    ["5-7", "SUN,FRI,SAT"],
    ["0-6", "*"],
  ])("numbers the day of the week %s as AWS does", (days, expected) => {
    expect(cron(`0 14 * * ${days}`)).toBe(`cron(0 14 ? * ${expected} *)`);
  });

  it.each([
    "0 14 1 * 1",
    "0 14 1-31 * 1",
    "0 14 * *",
    "0 0 14 * * *",
    "@daily",
    "0 0 L * *",
    "0 0 * * 1#2",
    "0 0 ? * 1",
    "60 * * * *",
    "0 0 30 2 *",
  ])("refuses %s, naming the sweep", (expression) => {
    expect(() => cron(expression)).toThrow('Sweep "digest"');
  });

  it.each([
    "rate(5 minutes)",
    {},
    { every: "0 minutes" },
    { every: "5 weeks" },
    { every: "1 hour", cron: "0 * * * *" },
  ])("refuses %j, naming the sweep", (schedule) => {
    expect(() => awsSchedule("digest", schedule as SweepSchedule)).toThrow('Sweep "digest"');
  });
});
