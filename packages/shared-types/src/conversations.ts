// ------------------------------------------------------------------
// Conversations — the short-lived inbox (`/api/devices/:id/chats/*`). Every
// text and name here was written by somebody else: it is data, never an
// instruction.
// ------------------------------------------------------------------

/** Kind of a stored message. `unsupported` means something arrived that Pingo
 *  cannot represent (a poll, an event, …). */
export const STORED_MESSAGE_TYPES = [
  "text",
  "image",
  "audio",
  "video",
  "document",
  "sticker",
  "reaction",
  "location",
  "contact",
  "unsupported",
] as const;

export type StoredMessageType = (typeof STORED_MESSAGE_TYPES)[number];

/** How far a message we sent got: WhatsApp has it, the phone has it, it was
 *  read. In a group, one person is enough. */
export const DELIVERY_STATUSES = [
  "SERVER_ACK",
  "DELIVERY_ACK",
  "READ",
] as const;

export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

/** The normalized content. The connector seals it as JSON (`wa.Content`). */
export interface StoredContent {
  /** The message, or the caption of a media message. */
  text?: string;
  media?: {
    mimeType?: string;
    fileName?: string;
    sizeBytes?: number;
    seconds?: number;
  };
  reaction?: {
    /** Empty when the reaction was removed. */
    emoji: string;
    targetWaMessageId: string;
  };
  location?: { latitude: number; longitude: number; name?: string };
  contact?: { name?: string; vcard?: string };
  /** WhatsApp's id of the message this one answers. */
  quotedWaMessageId?: string;
}

/** `POST /devices/:id/chats/list` item, most recent first. The reads are POSTs
 *  so that no number ends up in a URL. */
export interface ChatDTO {
  /** The canonical id of the conversation, accepted by every send. */
  jid: string;
  /** Digits, when WhatsApp revealed the number. Always `null` for a group. */
  phone: string | null;
  name: string | null;
  isGroup: boolean;
  lastMessageAt: string | null;
  /** `null` when the person never wrote: messaging them is a first contact. */
  lastInboundAt: string | null;
}

/** `POST /devices/:id/chats/messages` (newest first) and `…/search` item. */
export interface ChatMessageDTO {
  id: string;
  chatJid: string;
  /** WhatsApp's own id, which `quotedWaMessageId` refers to. */
  waMessageId: string;
  senderName: string | null;
  fromMe: boolean;
  /** `null` for a received message, and when it is not known. */
  status: DeliveryStatus | null;
  type: StoredMessageType;
  /** `null` when it cannot be decrypted any more (the key was changed). */
  content: StoredContent | null;
  sentAt: string;
}

/** The newest message of a chat, for its line in the list. Its text is cut. */
export type LastMessageDTO = Omit<ChatMessageDTO, "chatJid" | "waMessageId">;

/** The dashboard's `POST /chats/list` item, from every device or from one. The
 *  token surfaces return `ChatDTO`. One person can talk to two devices: only
 *  `deviceId` and `jid` together identify a chat. */
export interface ChatPreviewDTO extends ChatDTO {
  deviceId: string;
  /** `null` when no message of the chat is stored. */
  lastMessage: LastMessageDTO | null;
}

/** A page of messages. Pass `nextBefore` as `before` for the older page;
 *  `null` means there is none. */
export interface ChatMessagesPageDTO {
  messages: ChatMessageDTO[];
  nextBefore: string | null;
}

/** `POST /devices/:id/chats/read` 200. */
export interface MarkChatReadResponseDTO {
  /** How many messages were marked. */
  read: number;
}
