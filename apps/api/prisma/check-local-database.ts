/* eslint-disable no-console -- CLI script: console output is the intended UX */
/** First step of `db:prepare`: stops before `migrate deploy` can run. */
import "dotenv/config";
import { assertLocalDatabase } from "../src/core/database/local-database-guard";

try {
  assertLocalDatabase(process.env);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
