// ------------------------------------------------------------------
// Messaging — send + status wire contract. Every send is `202 Accepted`
// (queued, NOT delivered) and requires an `Idempotency-Key` header.
// ------------------------------------------------------------------

/** Content kind of a sent message. Mirrors the Prisma `outbox_message_type`
 *  enum. A group send is a `text` message to a `@g.us` JID. */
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
 * Delivery lifecycle. Mirrors the Prisma `message_status` enum, except its
 * retired `HELD`, which nothing writes any more:
 * `PENDING → SENDING → SERVER_ACK → DELIVERY_ACK → READ`.
 *
 * `UNCERTAIN` was interrupted and may have left: it is never sent again, and a
 * later receipt settles it. `FAILED` was not sent, or (official only) not delivered. `PLAYED` is a voice
 * message that was heard (official only).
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

/** Which surface accepted a send. Mirrors the Prisma `outbox_source` enum. */
export const MESSAGE_SOURCES = ["dashboard", "api", "mcp"] as const;

export type MessageSource = (typeof MESSAGE_SOURCES)[number];

// Media fields accept a URL or base64, but the API caps JSON bodies — in
// practice they are URLs.

/** `POST /devices/:id/messages` body. */
export interface SendTextMessageRequestDTO {
  phone: string;
  text: string;
}

/** `POST /devices/:id/messages/chat` body: a message to a conversation of the
 *  inbox, optionally quoting one of its messages. */
export interface SendChatMessageRequestDTO {
  chatJid: string;
  text: string;
  quotedMessageId?: string;
}

/** `POST /devices/:id/messages/group` body. `groupJid` comes from
 *  `GET /devices/:id/groups`. */
export interface SendGroupMessageRequestDTO {
  groupJid: string;
  text: string;
}

/** `POST /devices/:id/messages/image` body. */
export interface SendImageMessageRequestDTO {
  phone: string;
  image: string;
  caption?: string;
}

/** `POST /devices/:id/messages/audio` body. */
export interface SendAudioMessageRequestDTO {
  phone: string;
  audio: string;
}

/** `POST /devices/:id/messages/video` body. */
export interface SendVideoMessageRequestDTO {
  phone: string;
  video: string;
  caption?: string;
}

/** `POST /devices/:id/messages/document` body. */
export interface SendDocumentMessageRequestDTO {
  phone: string;
  document: string;
  fileName?: string;
  caption?: string;
}

/** Who a message really goes to, after WhatsApp resolved the number. */
export interface MessageRecipientDTO {
  jid: string;
  /** Digits, when known. */
  phone: string | null;
  name: string | null;
}

/** Every send's 202 body. `status` is the stored status (also on an idempotent
 *  replay) — poll `GET /messages/:id`. */
export interface SendMessageResponseDTO {
  messageId: string;
  status: MessageStatus;
  recipient: MessageRecipientDTO;
}

/** `GET /messages/queue` — the account's send backlog, for the counters. */
export interface QueueSummaryResponseDTO {
  /** Accepted but not yet handed to WhatsApp. */
  pending: number;
}

/** `GET /messages/:id` — the authoritative, pollable status. Never carries the
 *  recipient or the content. */
export interface MessageStatusResponseDTO {
  messageId: string;
  status: MessageStatus;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
}
