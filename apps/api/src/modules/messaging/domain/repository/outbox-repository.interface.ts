import type {
  MessageSource,
  QueueSummaryResponseDTO,
} from "@pingo/shared-types";
import { OutboxMessage } from "../entity/outbox-message.entity";
import { type MessageStatus } from "../value-object/message-status";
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
  status: Extract<MessageStatus, "HELD" | "PENDING">;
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
 * The send queue. The API adds to it and decides what needs a person; the
 * connector does the rest.
 *
 * The rows have no `account_id`: their tenant is the device. Methods that take
 * an `accountId` are scoped through it. For the others, the CALLER must have
 * resolved the device with `IDevicesRepository.findById(accountId, …)`.
 */
export interface IOutboxRepository {
  // ── Tenant-scoped ───────────────────────────────────────────────────────
  findById(accountId: string, id: string): Promise<OutboxMessage | null>;
  summarize(accountId: string): Promise<QueueSummaryResponseDTO>;
  /** Messages that need a person: up to `limit` held, then uncertain, then
   *  failed, each newest first. Rejected ones are left out: somebody has
   *  already decided. */
  listForReview(accountId: string, limit: number): Promise<OutboxMessage[]>;
  /**
   * Moves a message only if its status is still one of `from`, and returns
   * whether it moved: two people deciding at once cannot both win. The change
   * goes to the device's event log in the same transaction.
   */
  transition(
    accountId: string,
    id: string,
    from: MessageStatus[],
    to: {
      status: MessageStatus;
      failureReason: string | null;
      /** Restarts the deadline, the attempts and the wait. */
      requeueUntil?: Date;
    },
  ): Promise<boolean>;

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
