import type {
  QueueFailure,
  WorkState,
} from "@shared/provider/queue-provider.interface";
import type { HistorySync } from "../entity/history-sync.entity";
import type { HistorySyncWork } from "../value-object/history-sync";

/** A chat whose older messages can be asked for. */
export interface HistoryChat {
  id: string;
  jid: string;
}

export type HistorySyncEnd = "DONE" | "FAILED";

/**
 * The imports of the WhatsApp Web history. A MANUAL one is the work of the
 * `history-sync` queue; a PAIRING one is written by the connector.
 *
 * Request-driven methods are scoped by `accountId` (R1): another account's
 * import resolves to `null`. The `*Internal` ones serve the queue, which only
 * knows the id; never reach them from a request.
 */
export interface IHistorySyncsRepository {
  // ── Tenant-scoped (request-driven, R1) ──────────────────────────────────
  findActive(accountId: string, deviceId: string): Promise<HistorySync | null>;
  /** A new QUEUED one. Null when the device already has an active one
   *  (`history_sync_active_key`), even one created meanwhile. */
  createManual(
    accountId: string,
    deviceId: string,
  ): Promise<HistorySync | null>;
  /** Newest first. `active`: only QUEUED and RUNNING. */
  list(accountId: string, filter: { active: boolean }): Promise<HistorySync[]>;
  findById(accountId: string, id: string): Promise<HistorySync | null>;
  /** Ends an active one as CANCELED; what it imported stays. Returns it as it
   *  is now, or null when the account has no such import. */
  cancel(accountId: string, id: string, now: Date): Promise<HistorySync | null>;
  /** Ends as DONE an active PAIRING one that the phone stopped feeding before
   *  `idleSince`: the phone never reports the end of an incomplete sync. True
   *  when one was closed. */
  closeIdlePairing(
    accountId: string,
    deviceId: string,
    idleSince: Date,
    now: Date,
  ): Promise<boolean>;

  // ── System-triggered (the queue) ─────────────────────────────────────────
  findInternal(id: string): Promise<HistorySync | null>;
  /** QUEUED → RUNNING. False when it is no longer active (canceled). */
  startInternal(id: string, now: Date): Promise<boolean>;
  /** Only while RUNNING: false once it was canceled. */
  progressInternal(
    id: string,
    progress: { done: number; total: number },
  ): Promise<boolean>;
  /** Ends an active one. False when it had already ended. */
  finishInternal(
    id: string,
    end: HistorySyncEnd,
    errorCode: string | null,
    now: Date,
  ): Promise<boolean>;
  /** The chats of the device that have a message to start from, in a stable
   *  order: a job that resumes skips the `done` first ones. */
  listChatsInternal(deviceId: string): Promise<HistoryChat[]>;
  /** Active MANUAL ones no worker was told about since `before`. */
  claimPendingInternal(
    before: Date,
    now: Date,
    limit: number,
  ): Promise<{ syncId: string; since: Date }[]>;
  /** Records the dead letter and, when new, ends the import as FAILED. */
  failInternal(failure: QueueFailure<HistorySyncWork>): Promise<void>;
  /** True while it is still active: a redrive goes on from `done`. */
  reopenInternal(id: string): Promise<boolean>;
  stateInternal(id: string): Promise<WorkState>;
}
