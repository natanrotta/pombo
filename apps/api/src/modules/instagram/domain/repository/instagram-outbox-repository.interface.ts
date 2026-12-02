import type {
  MessageErrorDTO,
  MessageSource,
  MessageStatus,
  MetaErrorReason,
  StoredContent,
} from "@pingo/shared-types";
import type { InstagramOutgoing } from "../provider/instagram-graph-api.interface";

export interface InstagramOutboxMessage {
  id: string;
  deviceId: string;
  chatId: string;
  requestHash: string;
  status: MessageStatus;
  error: MessageErrorDTO | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface EnqueueInstagramData {
  accountId: string;
  deviceId: string;
  chatId: string;
  idempotencyKey: string;
  requestHash: string;
  source: MessageSource;
  sentByUserId: string | null;
  outgoing: InstagramOutgoing;
  content: StoredContent;
  /** The upload whose file it sends: its `message_media` copies it. */
  mediaUploadId?: string | null | undefined;
  replyToMessageId: string | null;
  expiresAt: Date;
  now: Date;
}

/** A message that this worker, and no other, has to send. */
export interface ClaimedInstagramMessage {
  id: string;
  deviceId: string;
  chatId: string;
  /** Null when what was stored cannot be read. */
  outgoing: InstagramOutgoing | null;
  attempts: number;
  expiresAt: Date;
  windowClosesAt: Date | null;
  /** The person. */
  to: string;
}

export interface InstagramSendError {
  code: number | null;
  reason: MetaErrorReason | "expired" | "unreadable";
  details: string | null;
}

/**
 * The send queue of the Instagram devices, and the messages it sends: each row
 * and its message have the same id, and always change together.
 */
export interface IInstagramOutboxRepository {
  // ── Tenant-scoped ───────────────────────────────────────────────────────
  findById(
    accountId: string,
    id: string,
  ): Promise<InstagramOutboxMessage | null>;

  // ── The caller has resolved the device ──────────────────────────────────
  findByIdempotencyKey(
    deviceId: string,
    idempotencyKey: string,
  ): Promise<InstagramOutboxMessage | null>;
  /** Saves the message, which is in the chat from then on, and its place in the
   *  queue. `isNew` is false when the key was already used, even by a concurrent
   *  request. */
  enqueue(
    data: EnqueueInstagramData,
  ): Promise<{ message: InstagramOutboxMessage; isNew: boolean }>;

  // ── System-triggered (no tenant scope; never reachable from a request) ───
  /** Takes the oldest message of a chat, if it is due and none is being sent.
   *  Its status says so BEFORE anything leaves. */
  claimNext(
    chatId: string,
    now: Date,
    leaseUntil: Date,
  ): Promise<ClaimedInstagramMessage | null>;
  /** When the oldest one can be tried; null when nothing waits. */
  nextAttemptAt(chatId: string): Promise<Date | null>;
  /** Meta accepted it. Its echo may have come first. */
  complete(message: ClaimedInstagramMessage, mid: string): Promise<void>;
  /** It certainly did not leave. */
  reschedule(id: string, at: Date): Promise<void>;
  fail(
    message: Pick<ClaimedInstagramMessage, "id" | "deviceId">,
    error: InstagramSendError,
    now: Date,
  ): Promise<void>;
  /** Nobody knows whether it left. It is never sent again by itself. */
  markUncertain(id: string, deviceId: string): Promise<void>;
  /** What a crash left as being sent becomes uncertain, and what was not sent
   *  in time fails. */
  settleStale(now: Date): Promise<void>;
  /** The chats with something due before `before`, the longest wait first. */
  listOverdue(before: Date, limit: number): Promise<string[]>;
  /** Purges the ones that are over. The messages are kept for good. */
  purge(before: Date): Promise<number>;
}
