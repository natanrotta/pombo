import type {
  MessageSource,
  StoredContent,
  StoredMessageType,
} from "@pingo/shared-types";
import type { SentFile } from "@modules/conversations/domain/provider/channel.interface";
import { OutboxMessage } from "../entity/outbox-message.entity";
import { type MessageType } from "../value-object/message-type";
import type {
  CarrierType,
  OutgoingContent,
} from "../value-object/outgoing-content";

export interface EnqueueData {
  deviceId: string;
  idempotencyKey: string;
  requestHash: string;
  source: MessageSource;
  /** null when it does not come from the dashboard. */
  sentByUserId: string | null;
  toJid: string;
  /** The person's phone (digits), when known: their chat gets it. */
  phone?: string | null | undefined;
  type: MessageType;
  content: OutgoingContent;
  /** How the chat shows it until WhatsApp takes it (`toPreview`). */
  stored: { type: StoredMessageType | CarrierType; content: StoredContent };
  /** The message it quotes, of the same chat. */
  replyToMessageId?: string | null | undefined;
  /** The message's own copy of the upload it sends (`content.media` is a
   *  link to it): the row has its file from the start. */
  media?: SentFile | null | undefined;
  expiresAt: Date;
  /** Set when the recipient never wrote to this number: the send is refused if
   *  it would exceed this many different people since `since`. */
  firstContact: { limit: number; since: Date } | null;
}

/** A send as it was queued: what sending it again needs. */
export interface QueuedSend {
  message: OutboxMessage;
  stored: EnqueueData["stored"];
  replyToMessageId: string | null;
  /** The file it was sent with: one sent again shares it. */
  media: SentFile | null;
}

export type EnqueueResult =
  | { kind: "created"; message: OutboxMessage }
  /** The key was already used, by this request or by a concurrent one. */
  | { kind: "existing"; message: OutboxMessage }
  | { kind: "first-contact-limit" };

/**
 * The send queue of the QR code devices, which is `message`: the API adds a
 * PENDING message to its chat; the connector claims it, sends it and settles
 * it. Only what the API queued for such a device is seen here.
 *
 * Methods that take an `accountId` are scoped by it. For the others, the
 * CALLER must have resolved the device with
 * `IDevicesRepository.findById(accountId, …)`.
 */
export interface IOutboxRepository {
  // ── Tenant-scoped ───────────────────────────────────────────────────────
  findById(accountId: string, id: string): Promise<OutboxMessage | null>;
  /** A send of this device, with what it carried. */
  findQueued(
    accountId: string,
    deviceId: string,
    id: string,
  ): Promise<QueuedSend | null>;

  // ── The caller has resolved the device ──────────────────────────────────
  findByIdempotencyKey(
    deviceId: string,
    idempotencyKey: string,
  ): Promise<OutboxMessage | null>;
  /**
   * Checks the key and the first-contact limit, finds or creates the chat (a
   * group's too; brought back if it was deleted) and inserts the message, all
   * in one transaction that is serialized per device. Counting first and
   * inserting later would let simultaneous sends all fit under the limit. A
   * reaction or a delete for everyone needs its chat to exist
   * (`CHAT_NOT_FOUND`), and moves nothing.
   */
  enqueue(data: EnqueueData): Promise<EnqueueResult>;
  /**
   * The private chat of `jid`, found or created, and
   * brought back if it was deleted ("Nova conversa"). It never moves: a chat
   * with no message stays out of the inbox list (`last_message_at` NULL) until
   * its first one, and is opened by its id. Null when the device is not a
   * WhatsApp one of a QR code.
   */
  openChat(data: {
    deviceId: string;
    jid: string;
    phone: string | null;
  }): Promise<string | null>;
}
