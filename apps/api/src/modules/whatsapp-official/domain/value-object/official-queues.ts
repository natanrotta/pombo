import { z } from "zod";
import type { QueueDefinition } from "@shared/provider/queue-provider.interface";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface WebhookEventWork {
  eventId: string;
}

/** A POST of Meta's that was saved. */
export const WEBHOOK_EVENT_QUEUE: QueueDefinition<WebhookEventWork> = {
  name: "official-webhook-process",
  schema: z.object({ eventId: z.string() }),
  key: ({ eventId }) => eventId,
  mode: "once",
  concurrency: 8,
  // About an hour of attempts: longer than most outages.
  attempts: 12,
  backoffMs: 2000,
  stuckAfterMs: DAY_MS,
};

export interface OutboxWork {
  chatId: string;
}

/** "This chat has something to send". One chat at a time keeps its order. */
export const OUTBOX_QUEUE: QueueDefinition<OutboxWork> = {
  name: "official-message-send",
  schema: z.object({ chatId: z.string() }),
  key: ({ chatId }) => chatId,
  mode: "wake",
  concurrency: 8,
  attempts: 5,
  backoffMs: 1000,
  // Chats per second, not messages: a job sends what its chat has. It only keeps
  // a burst close to Meta's limit for one number (80 messages per second). Going
  // over it is not an error: Meta says so, and it waits.
  limiter: { max: 80, durationMs: 1000 },
};

export interface TemplatePageWork {
  syncId: string;
  page: number;
}

/** Fetches a page and saves it. One sync has one page at a time. Meta counts
 *  these calls per app as well as per WABA, so the limiter keeps every worker
 *  together under a few per second, however many accounts import at once. A
 *  rate limit of Meta's is tried again here (about a minute in all); after
 *  that the import fails, and the auto-sync tries it again later. */
export const TEMPLATE_FETCH_QUEUE: QueueDefinition<TemplatePageWork> = {
  name: "official-template-fetch",
  schema: z.object({ syncId: z.string(), page: z.number().int() }),
  key: ({ syncId, page }: TemplatePageWork) => `${syncId}-${page}`,
  mode: "once",
  concurrency: 2,
  attempts: 5,
  backoffMs: 5000,
  limiter: { max: 4, durationMs: 1000 },
  stuckAfterMs: 60 * 60 * 1000,
};

export interface HealthWork {
  deviceId: string;
}

export const HEALTH_QUEUE: QueueDefinition<HealthWork> = {
  name: "official-health-check",
  schema: z.object({ deviceId: z.string() }),
  key: ({ deviceId }) => deviceId,
  mode: "once",
  concurrency: 2,
  attempts: 3,
  backoffMs: 5000,
};
