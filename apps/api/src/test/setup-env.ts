import dotenv from "dotenv";
import path from "node:path";

/**
 * Unit tests never need real secrets, but any spec that reaches `core/config`
 * exits the process when a required variable is missing. The local `.env`
 * loads first and wins (dotenv never overrides a set variable); the committed
 * `.env.example` fills whatever is left, so CI and fresh worktrees without an
 * `.env` still run the suite.
 *
 * This holds because every spec in this project's `vitest.config.ts` is a unit
 * test with no real database or Redis connection. A suite that needs a live
 * service must not rely on this fallback — it would get the example's fake
 * `DATABASE_URL` instead of failing loudly. The `*.db.spec.ts` files are the
 * exception: they run only with `API_TEST_DATABASE_URL`, which must be a
 * DISPOSABLE database with the migrations applied.
 */
const API_ROOT = path.resolve(__dirname, "../..");

if (process.env["API_TEST_DATABASE_URL"]) {
  process.env["DATABASE_URL"] = process.env["API_TEST_DATABASE_URL"];
}
dotenv.config({ path: path.join(API_ROOT, ".env"), quiet: true });
dotenv.config({ path: path.join(API_ROOT, ".env.example"), quiet: true });

// The same for the specs of the queues (`*.redis.spec.ts`): `host:port` of a
// DISPOSABLE Redis.
const testRedis = process.env["API_TEST_REDIS"];
if (testRedis) {
  const [host, port] = testRedis.split(":");
  process.env["QUEUE_REDIS_HOST"] = host;
  process.env["QUEUE_REDIS_PORT"] = port;
  process.env["QUEUE_REDIS_PASSWORD"] = "";
}
