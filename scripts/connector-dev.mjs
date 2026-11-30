#!/usr/bin/env node
// Builds and runs the WhatsApp connector (apps/connector) for local development,
// with the settings of apps/api/.env, so the two always agree.
//
// It is optional: with no Go installed, or with WHATSAPP_ENABLED=false, it says
// so and exits 0, and the rest of `yarn dev` goes on.
//
// The binary runs directly, not through `go run`, which does not pass signals
// on: the connector would die without closing its WhatsApp sessions.
//
// With arguments, it runs that command of the connector instead, such as
// `node scripts/connector-dev.mjs convert-content`.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const connectorDir = join(root, "apps/connector");
const envFile = join(root, "apps/api/.env");

const command = process.argv.slice(2);

/** Says why the connector did not start, and lets `yarn dev` go on. */
function skip(reason) {
  console.log(`[connector] not started: ${reason}`);
  process.exit(command.length > 0 ? 1 : 0);
}

if (!existsSync(envFile)) {
  skip("apps/api/.env does not exist yet (`yarn db:prepare` creates it)");
}
// A variable of the shell wins over the file, as in the API.
const env = { ...parseEnv(readFileSync(envFile, "utf8")), ...process.env };

if (command.length === 0 && env.WHATSAPP_ENABLED !== "true") skip("WHATSAPP_ENABLED is not true");
if (spawnSync("go", ["version"]).status !== 0) {
  skip("Go is not installed (see apps/connector/README.md)");
}

const binary = join(connectorDir, "bin/connector");
const build = spawnSync("go", ["build", "-o", binary, "./cmd/connector"], {
  cwd: connectorDir,
  stdio: "inherit",
});
if (build.status !== 0) process.exit(build.status ?? 1);

// Only what the connector reads: the API's other secrets stay out of it.
const CONNECTOR_KEYS = [
  "DATABASE_URL",
  // Only a command reads it.
  ...(command.length > 0 ? ["MESSAGE_ENCRYPTION_KEY"] : []),
  "CONNECTOR_TOKEN",
  "CONNECTOR_ADDRESS",
  "LOG_LEVEL",
  "SEND_GAP_MIN_MS",
  "SEND_GAP_MAX_MS",
  "SEND_MAX_PER_MINUTE",
  "SEND_TYPING",
  "WATCHDOG_SILENCE_MINUTES",
  "PHONE_INACTIVE_ALERT_DAYS",
  "OUTREACH_PAUSE_HOURS",
];
const connectorEnv = { PATH: process.env.PATH, HOME: process.env.HOME };
for (const key of CONNECTOR_KEYS) {
  if (env[key]) connectorEnv[key] = env[key];
}
// Listens where the API will look for it.
if (!connectorEnv.CONNECTOR_ADDRESS && env.CONNECTOR_URL) {
  connectorEnv.CONNECTOR_ADDRESS = new URL(env.CONNECTOR_URL).host;
}

const child = spawn(binary, command, { env: connectorEnv, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => child.kill("SIGTERM"));
}
child.on("error", (error) => {
  console.error(`[connector] ${error.message}`);
  process.exit(1);
});
child.on("exit", (code, signal) => process.exit(signal ? 1 : (code ?? 1)));
