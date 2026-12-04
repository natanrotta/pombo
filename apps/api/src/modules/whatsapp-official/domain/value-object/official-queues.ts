import { z } from "zod";
import type { QueueDefinition } from "@shared/provider/queue-provider.interface";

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
