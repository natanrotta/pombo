// ------------------------------------------------------------------
// Messaging — send + status wire contract. Every send is `202 Accepted`
// (NOT delivered) and requires an `Idempotency-Key` header. The `messageId`
// it answers with is the id of the message in the chat, on every channel: the
// row exists from that moment, and also when the send fails.
// ------------------------------------------------------------------

/** Content kind of a send of the WhatsApp QR channel, as the connector reads
 *  it (`type` of `message.outgoing`). A group send is a `text` message to a
 *  `@g.us` JID. */
export const MESSAGE_TYPES = [
  "text",
  "image",
  "audio",
  "video",
  "document",
  "reaction",
  "sticker",
  "gif",
  "location",
  "contacts",
  "revoke",
] as const;

export type MessageType = (typeof MESSAGE_TYPES)[number];

/**
 * Delivery lifecycle. Mirrors the Prisma `message_status` enum:
 * `PENDING → SENDING → SERVER_ACK → DELIVERY_ACK → READ`.
 *
 * `SENDING` and `UNCERTAIN` are of the WhatsApp QR channel only: `UNCERTAIN`
 * was interrupted and may have left, so it is never sent again, and a later
 * receipt settles it. A send to Meta (official, Instagram) is `PENDING` only
 * while its request runs, and then `SERVER_ACK` or `FAILED`: nothing sends it
 * again but `POST …/messages/:id/resend`. `FAILED` was not sent, or (official
 * only) not delivered. `PLAYED` is a voice message that was heard (official
 * only).
 */
export const MESSAGE_STATUSES = [
  "PENDING",
  "SENDING",
  "UNCERTAIN",
  "SERVER_ACK",
  "DELIVERY_ACK",
  "READ",
  "PLAYED",
  "FAILED",
] as const;

export type MessageStatus = (typeof MESSAGE_STATUSES)[number];

/** Which surface accepted a send: the Prisma `message_source` enum but for
 *  `phone`, which is what nobody sent through Pingo. */
export const MESSAGE_SOURCES = ["dashboard", "api", "mcp"] as const;

export type MessageSource = (typeof MESSAGE_SOURCES)[number];

/** Who a message really goes to, after WhatsApp resolved the number. */
export interface MessageRecipientDTO {
  jid: string;
  /** Digits, when known. */
  phone: string | null;
  name: string | null;
}

/** Every send's 202 body. `status` is the stored status (also on an idempotent
 *  replay) — poll `GET …/messages/:messageId`. */
export interface SendMessageResponseDTO {
  messageId: string;
  status: MessageStatus;
  /** The chat the message is in, from now on. */
  chatId: string;
  recipient: MessageRecipientDTO;
}

/** Where a send of the WhatsApp QR channel is — the authoritative, pollable status. Never carries the
 *  recipient or the content. */
export interface MessageStatusResponseDTO {
  messageId: string;
  status: MessageStatus;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
}
