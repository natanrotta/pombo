import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * First local start: creates `.env` from `.env.example` with a random
 * JWT_SECRET, and returns whether it did. It never changes an existing `.env`,
 * and creates nothing when the environment is already configured by other
 * means (CI, e2e, a container).
 */
export function ensureLocalEnv(
  apiRoot: string,
  env: Record<string, string | undefined>,
): boolean {
  const target = path.join(apiRoot, ".env");
  if (env["NODE_ENV"] || env["DATABASE_URL"] || existsSync(target)) {
    return false;
  }

  const example = readFileSync(path.join(apiRoot, ".env.example"), "utf8");
  const secret = randomBytes(48).toString("base64url");
  writeFileSync(
    target,
    example.replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${secret}`),
    // `wx`: fail instead of overwriting. Only the owner may read the secret.
    { flag: "wx", mode: 0o600 },
  );
  return true;
}
