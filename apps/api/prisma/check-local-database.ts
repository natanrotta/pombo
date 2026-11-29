/* eslint-disable no-console -- CLI script: console output is the intended UX */
/** First step of `db:prepare`: stops before `migrate deploy` can run. */
import path from "node:path";
import dotenv from "dotenv";
import { ensureLocalEnv } from "../src/core/config/ensure-local-env";
import { assertLocalDatabase } from "../src/core/database/local-database-guard";

const apiRoot = path.resolve(__dirname, "..");

try {
  const written = ensureLocalEnv(apiRoot, process.env);
  if (written.length > 0) {
    console.log(`apps/api/.env: generated ${written.join(", ")}.`);
  }
  dotenv.config({ path: path.join(apiRoot, ".env"), quiet: true });
  assertLocalDatabase(process.env);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
