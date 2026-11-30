import type { RedisOptions } from "ioredis";
import { env } from "@core/config";

const MAX_RECONNECT_DELAY_MS = 5000;

const base = (): RedisOptions => ({
  host: env.QUEUE_REDIS_HOST ?? env.REDIS_HOST,
  port: env.QUEUE_REDIS_PORT ?? env.REDIS_PORT,
  password: env.QUEUE_REDIS_PASSWORD ?? env.REDIS_PASSWORD,
  db: env.QUEUE_REDIS_DB ?? env.REDIS_DB,
  connectTimeout: 10_000,
  // Without it, a connection that a firewall dropped looks alive.
  keepAlive: 30_000,
  // It never gives up: a worker that did would stay up, processing nothing.
  retryStrategy: (attempt) => Math.min(attempt * 200, MAX_RECONNECT_DELAY_MS),
});

/** To add and to read jobs. It fails instead of waiting for Redis, because
 *  somebody is waiting for the answer. */
export const producerConnection = (): RedisOptions => ({
  ...base(),
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false,
});

/** To process jobs, which waits for Redis as long as it takes. */
export const workerConnection = (): RedisOptions => ({
  ...base(),
  maxRetriesPerRequest: null,
});
