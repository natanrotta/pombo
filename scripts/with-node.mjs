#!/usr/bin/env node
// Runs a command on the Node version of `.nvmrc`. `.claude/launch.json` uses it
// because the app starts the dev servers with the machine's default Node, and
// Yarn refuses to run any script outside `engines`. In a terminal: `nvm use`.
//
//   node scripts/with-node.mjs <command> [args...]
//
// If nvm does not have that version, the command runs on the current Node and
// Yarn reports the mismatch.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

const version = readFileSync(new URL("../.nvmrc", import.meta.url), "utf8").trim();
const nvmDir = process.env.NVM_DIR ?? join(homedir(), ".nvm");
const bin = join(nvmDir, "versions", "node", `v${version}`, "bin");
const env = { ...process.env };
if (existsSync(join(bin, "node"))) env.PATH = `${bin}${delimiter}${env.PATH}`;

const [command, ...args] = process.argv.slice(2);
const child = spawn(command, args, { env, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("error", (error) => {
  console.error(error.message);
  process.exit(1);
});
child.on("exit", (code, signal) => process.exit(signal ? 1 : (code ?? 1)));
