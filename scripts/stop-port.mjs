#!/usr/bin/env node
// Stops what listens on a local port, and waits for it to finish.
//
//   node scripts/stop-port.mjs 4455
//
// SIGTERM first: the connector needs a few seconds to finish a send and close
// its WhatsApp sessions. SIGKILL only if it does not leave by itself.
import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const port = process.argv[2];
if (!/^\d+$/.test(port ?? "")) {
  console.error("usage: node scripts/stop-port.mjs <port>");
  process.exit(1);
}

const listeners = () =>
  spawnSync("lsof", ["-nP", "-t", `-iTCP:${port}`, "-sTCP:LISTEN"], {
    encoding: "utf8",
  })
    .stdout?.split("\n")
    .filter(Boolean)
    .map(Number) ?? [];

function signal(name) {
  for (const pid of listeners()) {
    try {
      process.kill(pid, name);
    } catch {
      // It left in the meantime.
    }
  }
}

signal("SIGTERM");
for (let waited = 0; listeners().length > 0 && waited < 30_000; waited += 250) {
  await sleep(250);
}
signal("SIGKILL");
