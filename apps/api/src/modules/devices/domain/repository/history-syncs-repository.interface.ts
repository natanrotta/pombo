import type { HistorySyncProgressDTO } from "@pingo/shared-types";
import type { HistorySync } from "../entity/history-sync.entity";

/** A chat whose older messages can be asked for. */
export interface HistoryChat {
  id: string;
  jid: string;
}

/**
 * What of the WhatsApp Web history imports lives in Postgres. The import
 * asked for at pairing is the device's (`device_whatsapp.sync_history` and
 * `history_progress`), written by the connector; its id is the device's. A
 * "sync now" lives in the memory of the process that runs it
 * (`HistorySyncTracker`), and only its chats and its notices come from here.
 *
 * Request-driven methods are scoped by `accountId` (R1): another account's
 * device resolves to `null`. The `*Internal` ones serve the import that runs;
 * never reach them from a request.
 */
export interface IHistorySyncsRepository {
  // ── Tenant-scoped (request-driven, R1) ──────────────────────────────────
  /** The pairing imports of the account that reported something, newest
   *  first. One the phone has not fed since `idleSince` is over (DONE): the
   *  phone never reports the end of a sync it could not complete. `active`:
   *  only the ones still RUNNING. */
  listPairing(
    accountId: string,
    idleSince: Date,
    filter: { active: boolean },
  ): Promise<HistorySync[]>;
  /** Ends the pairing import of the device (a cancel, or a "sync now" that
   *  takes its place); what it imported stays. Returns it as it is now, or
   *  null when the account has no such WhatsApp Web device or it never
   *  reported anything. */
  stopPairing(
    accountId: string,
    deviceId: string,
    idleSince: Date,
  ): Promise<HistorySync | null>;

  // ── System-triggered (the import that runs) ──────────────────────────────
  /** The chats of the device that have a message to start from. */
  listChatsInternal(deviceId: string): Promise<HistoryChat[]>;
  /** Tells the dashboards of the account, in every process, where an import
   *  is (`history_sync.progress` on the live stream). */
  notifyInternal(
    accountId: string,
    deviceId: string,
    progress: HistorySyncProgressDTO,
  ): Promise<void>;
}
