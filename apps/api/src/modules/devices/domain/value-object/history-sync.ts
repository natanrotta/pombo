import { z } from "zod";
import type { HistorySyncStatus } from "@pingo/shared-types";
import type { QueueDefinition } from "@shared/provider/queue-provider.interface";

/**
 * An import of the WhatsApp Web history. Declared once in
 * `@pingo/shared-types` and mirrored by the Prisma enums `history_sync_status`
 * and `history_sync_trigger` (`history-sync.spec.ts` pins them).
 */
export type {
  HistorySyncStatus,
  HistorySyncTrigger,
} from "@pingo/shared-types";

/** One at a time per device (`history_sync_active_key`). */
export const ACTIVE_HISTORY_SYNC_STATUSES = [
  "QUEUED",
  "RUNNING",
] as const satisfies readonly HistorySyncStatus[];

export const isActiveHistorySync = (status: HistorySyncStatus): boolean =>
  (ACTIVE_HISTORY_SYNC_STATUSES as readonly HistorySyncStatus[]).includes(
    status,
  );

/** A "sync now" of a device. */
export interface HistorySyncWork {
  syncId: string;
}

/**
 * Drives a "sync now": asks the phone, chat by chat, for what came before the
 * oldest stored message. The row is the work (`history_sync`): a job lost with
 * Redis is announced again by the sweep, and a job that dies halfway goes on
 * from `done`. Each job runs for minutes, paced by the use case, so one at a
 * time per worker.
 */
export const HISTORY_SYNC_QUEUE: QueueDefinition<HistorySyncWork> = {
  name: "history-sync",
  schema: z.object({ syncId: z.string().min(1) }),
  key: ({ syncId }) => syncId,
  mode: "once",
  concurrency: 1,
  attempts: 3,
  backoffMs: 30_000,
};
