import { randomBytes } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { parse } from "dotenv";

const SECRETS: Record<string, () => string> = {
  JWT_SECRET: () => randomBytes(48).toString("base64url"),
  MESSAGE_ENCRYPTION_KEY: () => randomBytes(32).toString("base64"),
  CONNECTOR_TOKEN: () => randomBytes(32).toString("base64url"),
};

/** Secrets added after the first release: an older `.env` does not have them. */
const ADDED_LATER = ["MESSAGE_ENCRYPTION_KEY", "CONNECTOR_TOKEN"] as const;

/**
 * Local start: creates `.env` from `.env.example` with random secrets or, when
 * it already exists for a local setup, appends the secrets it does not have
 * yet. It never changes or removes a line. Returns the names it wrote.
 *
 * It does nothing when the environment is configured by other means (CI, e2e,
 * a container), or when the file is not for a local setup: there a person must
 * set the secrets, and the API refuses to start until they do.
 */
export function ensureLocalEnv(
  apiRoot: string,
  env: Record<string, string | undefined>,
): string[] {
  if (env["NODE_ENV"] || env["DATABASE_URL"]) return [];

  const target = path.join(apiRoot, ".env");
  if (existsSync(target)) return appendMissing(target);

  let content = readFileSync(path.join(apiRoot, ".env.example"), "utf8");
  for (const [name, generate] of Object.entries(SECRETS)) {
    content = content.replace(
      new RegExp(`^${name}=.*$`, "m"),
      () => `${name}=${generate()}`,
    );
  }
  // `wx`: fail instead of overwriting. Only the owner may read the secrets.
  writeFileSync(target, content, { flag: "wx", mode: 0o600 });
  return Object.keys(SECRETS);
}

function appendMissing(target: string): string[] {
  const current = parse(readFileSync(target));
  if (current["NODE_ENV"] !== "local") return [];
  const missing = ADDED_LATER.filter((name) => !(name in current));
  if (missing.length > 0) {
    const lines = missing.map((name) => `${name}=${SECRETS[name]!()}`);
    appendFileSync(target, `\n${lines.join("\n")}\n`);
  }
  return missing;
}
