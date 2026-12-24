#!/usr/bin/env node
import { buildContainer } from "./build.js";

const [command, ...rest] = process.argv.slice(2);
if (command !== "build" || rest.length > 0) {
  console.error("Usage: ballast-container build");
  process.exit(1);
}

const { entries } = await buildContainer();
console.log(entries.length > 0 ? `Built ${entries.join(" and ")}` : "No plugin needs a release or worker entry");
