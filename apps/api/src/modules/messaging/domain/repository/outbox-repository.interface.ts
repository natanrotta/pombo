import type {
  MessageSource,
  QueueSummaryResponseDTO,
} from "@pingo/shared-types";
import { OutboxMessage } from "../entity/outbox-message.entity";
import { type MessageType } from "../value-object/message-type";
import type { OutgoingContent } from "../value-object/outgoing-content";

export interface EnqueueData {
  deviceId: string;
  idempotencyKey: string;
  requestHash: string;
  source: MessageSource;
  /** null when it does not come from the dashboard. */
  sentByUserId: string | null;
  toJid: string;
  type: MessageType;
  content: OutgoingContent;
  /** The upload whose file it sends (`content.media` is a link to it). */
  mediaUploadId?: string | null | undefined;
  expiresAt: Date;
  /** Set when the recipient never wrote to this number: the send is refused if
   *  it would exceed this many different people since `since`. */
  firstContact: { limit: number; since: Date } | null;
}

export type EnqueueResult =
  | { kind: "created"; message: OutboxMessage }
  /** The key was already used, by this request or by a concurrent one. */
  | { kind: "existing"; message: OutboxMessage }
  | { kind: "first-contact-limit" };

/**
 * The send queue. The API adds to it; the connector does the rest.
 *
 * The rows have no `account_id`: their tenant is the device. Methods that take
 * an `accountId` are scoped through it. For the others, the CALLER must have
 * resolved the device with `IDevicesRepository.findById(accountId, …)`.
 */
export interface IOutboxRepository {
  // ── Tenant-scoped ───────────────────────────────────────────────────────
  findById(accountId: string, id: string): Promise<OutboxMessage | null>;
  /** The message the connector wrote for this send, once WhatsApp took it. */
  findStored(
    accountId: string,
    id: string,
  ): Promise<{ messageId: string; chatId: string } | null>;
  summarize(accountId: string): Promise<QueueSummaryResponseDTO>;

  // ── The caller has resolved the device ──────────────────────────────────
  findByIdempotencyKey(
    deviceId: string,
    idempotencyKey: string,
  ): Promise<OutboxMessage | null>;
  /**
   * Checks the key and the first-contact limit and inserts, all in one
   * transaction that is serialized per device. Counting first and inserting
   * later would let simultaneous sends all fit under the limit.
   */
  enqueue(data: EnqueueData): Promise<EnqueueResult>;

  // ── System-triggered (no tenant scope; never reachable from a request) ───
  /** Deletes old settled messages of every account. One still in the queue is
   *  never deleted: the connector settles it when it expires. */
  purge(before: Date): Promise<number>;
}
