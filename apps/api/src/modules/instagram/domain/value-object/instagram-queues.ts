import { z } from "zod";
import type { QueueDefinition } from "@shared/provider/queue-provider.interface";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface InstagramEventWork {
  eventId: string;
}

/** A POST of Meta's that was saved. */
export const INSTAGRAM_EVENT_QUEUE: QueueDefinition<InstagramEventWork> = {
  name: "instagram-webhook-process",
  schema: z.object({ eventId: z.string() }),
  key: ({ eventId }) => eventId,
  mode: "once",
  concurrency: 8,
  // About an hour of attempts: longer than most outages.
  attempts: 12,
  backoffMs: 2000,
  stuckAfterMs: DAY_MS,
};

export interface InstagramOutboxWork {
  chatId: string;
}

/** "This chat has something to send". One chat at a time keeps its order. */
export const INSTAGRAM_OUTBOX_QUEUE: QueueDefinition<InstagramOutboxWork> = {
  name: "instagram-message-send",
  schema: z.object({ chatId: z.string() }),
  key: ({ chatId }) => chatId,
  mode: "wake",
  concurrency: 8,
  attempts: 5,
  backoffMs: 1000,
  // Meta allows 100 texts per second for one account. Chats per second, not
  // messages: it only keeps a burst close to that.
  limiter: { max: 50, durationMs: 1000 },
};

export interface InstagramHealthWork {
  deviceId: string;
}

export const INSTAGRAM_HEALTH_QUEUE: QueueDefinition<InstagramHealthWork> = {
  name: "instagram-health-check",
  schema: z.object({ deviceId: z.string() }),
  key: ({ deviceId }) => deviceId,
  mode: "once",
  concurrency: 2,
  attempts: 3,
  backoffMs: 5000,
};
