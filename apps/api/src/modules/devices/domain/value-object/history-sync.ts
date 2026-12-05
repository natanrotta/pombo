import type { HistorySyncStatus } from "@pingo/shared-types";

/** An import of the WhatsApp Web history. Declared once in
 *  `@pingo/shared-types`. */
export type {
  HistorySyncStatus,
  HistorySyncTrigger,
} from "@pingo/shared-types";

/** One at a time per device. */
export const ACTIVE_HISTORY_SYNC_STATUSES = [
  "QUEUED",
  "RUNNING",
] as const satisfies readonly HistorySyncStatus[];

export const isActiveHistorySync = (status: HistorySyncStatus): boolean =>
  (ACTIVE_HISTORY_SYNC_STATUSES as readonly HistorySyncStatus[]).includes(
    status,
  );

/** A pairing import the phone has not fed for this long is over: the phone
 *  does not report the end of a sync it could not complete. */
export const PAIRING_IDLE_MS = 15 * 60 * 1000;
