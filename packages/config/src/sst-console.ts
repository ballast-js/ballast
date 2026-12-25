/** A TypeScript REPL with a stage's secrets loaded, like `rails console` */
import { spawn } from "node:child_process";
import * as readline from "node:readline/promises";
import { Resource } from "sst";
import { z } from "zod";
import type { Manifest } from "./index.js";

// `sst shell` sets no SST_STAGE; the stage is on the App resource
const linkedApp = z.object({ stage: z.string() });
const linkedSecret = z.object({ value: z.string() });

export type SstConsoleOptions = {
  /** Stages that have to be typed back before the REPL opens */
  confirmStages?: string[];
  /** Lines printed before the REPL, such as things to try */
  hints?: string[];
  /** The REPL to run */
  command?: [string, ...string[]];
};

async function confirm(stage: string): Promise<boolean> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`Type "${stage}" to open a REPL against ${stage.toUpperCase()}: `);
  rl.close();
  return answer.trim() === stage;
}

/**
 * Loads the manifest's secrets into the environment and opens a REPL, resolving with its exit code. Run it inside
 * `sst shell`, which is what gives the process a stage and its secrets.
 */
export async function openSstConsole(
  manifest: Manifest,
  { confirmStages = ["production"], hints = [], command = ["yarn", "tsx"] }: SstConsoleOptions = {},
): Promise<number> {
  const app = linkedApp.safeParse("App" in Resource ? Reflect.get(Resource, "App") : undefined);
  if (!app.success) throw new Error("No SST stage here. Run this inside `sst shell`, e.g. `sst shell --stage staging -- ...`");
  const { stage } = app.data;

  const loaded: string[] = [];
  for (const [name, { kind }] of Object.entries(manifest)) {
    if (kind !== "secret" || !(name in Resource)) continue;
    const secret = linkedSecret.safeParse(Reflect.get(Resource, name));
    // An optional secret that isn't set holds an empty placeholder
    if (!secret.success || !secret.data.value) continue;
    process.env[name] = secret.data.value;
    loaded.push(name);
  }

  console.log(`Stage: ${stage}`);
  console.log(`Loaded ${loaded.length} secrets: ${loaded.join(", ")}`);
  if (confirmStages.includes(stage) && !(await confirm(stage))) {
    console.error("Aborted.");
    return 1;
  }
  for (const hint of hints) console.log(hint);

  const [file, ...args] = command;
  const child = spawn(file, args, { stdio: "inherit", env: process.env });
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", (code) => resolve(code ?? 0));
  });
}
