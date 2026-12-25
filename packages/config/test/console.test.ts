import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { openSstConsole } from "../src/sst-console";
import { defineConfig, secret, variable } from "../src/index";

const resources = vi.hoisted(() => ({}) as Record<string, unknown>);
const spawn = vi.hoisted(() => vi.fn());
const question = vi.hoisted(() => vi.fn());

vi.mock("sst", () => ({ Resource: resources }));
vi.mock("node:child_process", () => ({ spawn }));
vi.mock("node:readline/promises", () => ({ createInterface: () => ({ question, close: () => {} }) }));

const manifest = defineConfig({ CONSOLE_SECRET: secret(), CONSOLE_UNSET: secret().optional(), PLAIN: variable() });

beforeEach(() => {
  Object.assign(resources, { CONSOLE_SECRET: { value: "s3cret" }, CONSOLE_UNSET: { value: "" } });
  spawn.mockImplementation(() => {
    const child = new EventEmitter();
    queueMicrotask(() => child.emit("exit", 0));
    return child;
  });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  for (const name of Object.keys(resources)) delete resources[name];
  delete process.env.CONSOLE_SECRET;
  vi.clearAllMocks();
});

describe("openSstConsole", () => {
  test("loads the secrets that are set and opens the REPL without asking", async () => {
    resources.App = { stage: "staging" };
    await expect(openSstConsole(manifest)).resolves.toBe(0);
    expect(process.env.CONSOLE_SECRET).toBe("s3cret");
    expect(process.env.CONSOLE_UNSET).toBeUndefined();
    expect(question).not.toHaveBeenCalled();
    expect(spawn).toHaveBeenCalledWith("yarn", ["tsx"], expect.anything());
  });

  test("never prints a secret's value", async () => {
    resources.App = { stage: "staging" };
    await openSstConsole(manifest);
    expect(JSON.stringify(vi.mocked(console.log).mock.calls)).not.toContain("s3cret");
  });

  test("opens production only once its name is typed", async () => {
    resources.App = { stage: "production" };
    question.mockResolvedValueOnce("yes");
    await expect(openSstConsole(manifest)).resolves.toBe(1);
    expect(spawn).not.toHaveBeenCalled();

    question.mockResolvedValueOnce("production");
    await expect(openSstConsole(manifest)).resolves.toBe(0);
    expect(spawn).toHaveBeenCalledOnce();
  });

  test("refuses to run outside sst shell", async () => {
    await expect(openSstConsole(manifest)).rejects.toThrow("sst shell");
    expect(spawn).not.toHaveBeenCalled();
  });
});
