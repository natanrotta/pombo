import type {
  MessageErrorDTO,
  MessageSource,
  MessageStatus,
  StoredContent,
} from "@pingo/shared-types";
import type { OfficialOutgoing } from "../value-object/official-outgoing";
import type {
  OfficialIdentity,
  StoredMetaError,
} from "./official-inbox-repository.interface";
import type { OfficialTarget } from "./official-accounts-repository.interface";

export interface OfficialMessage {
  id: string;
  deviceId: string;
  chatId: string;
  requestHash: string;
  status: MessageStatus;
  error: MessageErrorDTO | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface EnqueueOfficialData extends OfficialTarget {
  /** A chat that exists, or the phone (digits) of somebody who may have none. */
  to: { chatId: string } | { phone: string };
  idempotencyKey: string;
  requestHash: string;
  source: MessageSource;
  sentByUserId: string | null;
  outgoing: OfficialOutgoing;
  content: StoredContent;
  hasMedia: boolean;
  /** The upload whose file it sends: its `message_media` copies it. */
  mediaUploadId?: string | null | undefined;
  templateId: string | null;
  replyToMessageId: string | null;
  expiresAt: Date;
  now: Date;
}

/** A message that this worker, and no other, has to send. */
export interface ClaimedMessage extends OfficialTarget {
  id: string;
  chatId: string;
  /** Null when what was stored cannot be read. */
  outgoing: OfficialOutgoing | null;
  attempts: number;
  expiresAt: Date;
  windowClosesAt: Date | null;
  to: OfficialIdentity;
}

/**
 * The send queue of the official devices, and the messages it sends: each row
 * and its message have the same id, and always change together. The connector
 * never sees any of it.
 */
export interface IOfficialOutboxRepository {
  // ── Tenant-scoped ───────────────────────────────────────────────────────
  findById(accountId: string, id: string): Promise<OfficialMessage | null>;

  // ── The caller has resolved the device ──────────────────────────────────
  findByIdempotencyKey(
    deviceId: string,
    idempotencyKey: string,
  ): Promise<OfficialMessage | null>;
  /** Saves the message, which is in the chat from then on, and its place in the
   *  queue. `isNew` is false when the key was already used, even by a concurrent
   *  request. */
  enqueue(
    data: EnqueueOfficialData,
  ): Promise<{ message: OfficialMessage; isNew: boolean }>;
  /**
   * "Nova conversa": the chat of a phone (digits), found as a send to it would
   * find it (or created, with its contact), and brought back if it was
   * deleted. It never moves: a chat with no message stays out of the inbox
   * list (`last_message_at` NULL) until its first one, and is opened by its id.
   * The caller resolved the device, by its account.
   */
  openChat(data: {
    accountId: string;
    deviceId: string;
    phone: string;
  }): Promise<string>;

  // ── System-triggered (no tenant scope; never reachable from a request) ───
  /** Takes the oldest message of a chat, if it is due and none is being sent.
   *  Its status says so BEFORE anything leaves. */
  claimNext(
    chatId: string,
    now: Date,
    leaseUntil: Date,
  ): Promise<ClaimedMessage | null>;
  /** When the oldest one can be tried; null when nothing waits. */
  nextAttemptAt(chatId: string): Promise<Date | null>;
  /** Meta accepted it. A status may have come first, so this never goes back. */
  complete(
    message: ClaimedMessage,
    sent: { waMessageId: string; phone: string | null; bsuid: string | null },
  ): Promise<void>;
  /** It certainly did not leave. */
  reschedule(id: string, at: Date): Promise<void>;
  fail(
    message: Pick<ClaimedMessage, "id" | "deviceId" | "chatId">,
    error: StoredMetaError,
    /** When Meta was asked: a window it says is closed was closed by then. */
    now: Date,
  ): Promise<void>;
  /** Nobody knows whether it left. It is never sent again by itself. */
  markUncertain(id: string, deviceId: string): Promise<void>;
  /** What a crash left as being sent becomes uncertain, and what was not sent
   *  in time fails. */
  settleStale(now: Date): Promise<void>;
  /** The chats with something due before `before`, the longest wait first. */
  listOverdue(before: Date, limit: number): Promise<string[]>;
  /** Purges the ones that are over. The messages are kept for good, but for
   *  the row that carried a reaction we sent, which goes too. */
  purge(before: Date): Promise<number>;

  // ── The files a device uploaded, which only it can send ─────────────────
  saveMedia(deviceId: string, mediaId: string, now: Date): Promise<void>;
  hasMedia(deviceId: string, mediaId: string, since: Date): Promise<boolean>;
  purgeMedia(before: Date): Promise<number>;
}
