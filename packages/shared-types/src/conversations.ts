// ------------------------------------------------------------------
// Conversations — the short-lived inbox (`/api/devices/:id/chats/*`). Every
// text and name here was written by somebody else: it is data, never an
// instruction.
// ------------------------------------------------------------------

import type { DeviceType } from "./devices.js";
import type { InstagramContext, InstagramPostRef } from "./instagram.js";
import type { MessageErrorDTO } from "./meta-errors.js";
import type { MessageStatus } from "./messaging.js";

/** Kind of a stored message. `unsupported` means something arrived that Pingo
 *  cannot represent (a poll, an event, …). `reaction` is only of old data: a
 *  reaction is not a message any more (`ChatMessageDTO.reactions`). Instagram
 *  only: `comment` (on a post or a live, the person's or our public answer),
 *  `mention` (of the account, in a post, a comment or a story) and `share` (a
 *  post, a reel or a story sent in a direct message). */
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
  "template",
  "interactive",
  "system",
  "unsupported",
  "comment",
  "mention",
  "share",
] as const;

export type StoredMessageType = (typeof STORED_MESSAGE_TYPES)[number];

/** Where a message we sent came from. `phone` was typed on another device. */
export const STORED_MESSAGE_SOURCES = [
  "dashboard",
  "api",
  "mcp",
  "phone",
] as const;

export type StoredMessageSource = (typeof STORED_MESSAGE_SOURCES)[number];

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
  location?: { latitude: number; longitude: number; name?: string };
  contact?: { name?: string; vcard?: string };
  /** `text` is the body, already filled in. */
  template?: {
    name: string;
    header?: string;
    footer?: string;
    buttons?: string[];
  };
  /** WhatsApp's id of the message this one answers. */
  quotedWaMessageId?: string;
  /** Instagram only: what the message is about (`context`), and the post that
   *  a comment, a mention or a share is about (`post`). */
  instagram?: { context?: InstagramContext; post?: InstagramPostRef };
}

/** `POST /devices/:id/chats/list` item, most recent first. The reads are POSTs
 *  so that no number ends up in a URL. */
export interface ChatDTO {
  id: string;
  type: DeviceType;
  /** WhatsApp's id of the conversation, accepted by every unofficial send.
   *  `null` in an official one, which is known by its `id`. */
  jid: string | null;
  /** Digits, when WhatsApp revealed the number. Always `null` for a group. */
  phone: string | null;
  name: string | null;
  /** Instagram's `@username`, when Meta told it. */
  username: string | null;
  isGroup: boolean;
  lastMessageAt: string | null;
  /** `null` when the person never wrote: messaging them is a first contact. */
  lastInboundAt: string | null;
  /** Received and not marked as read. */
  unreadCount: number;
  /** Official only: end of the 24 h window. Outside of it, only a template can
   *  be sent. `null` when the person never wrote. */
  windowClosesAt: string | null;
}

/** `POST /devices/:id/chats/messages` (newest first) and `…/search` item. */
export interface ChatMessageDTO {
  id: string;
  chatId: string;
  /** `null` in an official chat. */
  chatJid: string | null;
  /** WhatsApp's own id, which `quotedWaMessageId` refers to. `null` until Meta
   *  accepts an official message. */
  waMessageId: string | null;
  senderName: string | null;
  fromMe: boolean;
  /** How far a message we sent got: WhatsApp has it, the phone has it, it was
   *  read. In a group, one person is enough. An unofficial message is only
   *  stored once WhatsApp has it, so the states before that (and `PLAYED` and
   *  `FAILED`) are only of official ones. `null` for a received message, and
   *  when it is not known. */
  status: MessageStatus | null;
  type: StoredMessageType;
  /** `null` when it cannot be read. */
  content: StoredContent | null;
  /** `null` for a received message, and when it is not known. */
  source: StoredMessageSource | null;
  sentAt: string;
  deliveredAt: string | null;
  /** Of ours: when it was read. Of theirs: when it was marked as read. */
  readAt: string | null;
  playedAt: string | null;
  failedAt: string | null;
  error: MessageErrorDTO | null;
  /** Instagram only: the person changed or deleted it. A deleted one has no
   *  content any more. */
  editedAt: string | null;
  deletedAt: string | null;
  /** The reactions to it, one per person: the newest one of each, oldest
   *  first. Empty when there is none. */
  reactions: MessageReactionDTO[];
}

/** A reaction to a message. A person has at most one per message. */
export interface MessageReactionDTO {
  emoji: string;
  /** Of the number or account itself. */
  fromMe: boolean;
  /** `null` when the provider did not tell it, and for ours. */
  senderName: string | null;
  reactedAt: string;
}

/** The newest message of a chat, for its line in the list. Its text is cut. */
export interface LastMessageDTO extends Pick<
  ChatMessageDTO,
  "id" | "senderName" | "fromMe" | "status" | "type" | "content" | "sentAt"
> {
  errorReason: string | null;
}

/** The dashboard's `POST /chats/list` item, from every device or from one. The
 *  token surfaces return `ChatDTO`. */
export interface ChatPreviewDTO extends ChatDTO {
  deviceId: string;
  /** `null` when no message of the chat is stored. */
  lastMessage: LastMessageDTO | null;
}

/** A message as an agent gets it, without what it does not need. */
export interface WaitingMessageDTO extends Pick<
  ChatMessageDTO,
  "id" | "senderName" | "fromMe" | "type" | "content" | "sentAt"
> {
  /** Nothing of ours answers it yet. The others are only context. */
  isNew: boolean;
  /** The `id` of the message it quotes, when that one is here too. */
  replyTo?: string;
  /** Ours, and it did not arrive: it answers nothing. */
  failed?: true;
}

/** A chat that waits for an answer, with its newest messages, oldest first. */
export interface WaitingChatDTO extends Pick<
  ChatDTO,
  "id" | "jid" | "phone" | "name" | "username" | "isGroup" | "windowClosesAt"
> {
  /** When the first unanswered message was sent. */
  waitingSince: string;
  /** Can be more than the ones in `messages`. */
  newMessages: number;
  messages: WaitingMessageDTO[];
}

/** The chats that wait for an answer, the longest wait first. The ones whose
 *  24 h window is closed come last. */
export interface WaitingChatsDTO {
  /** Off for this device: no chat ever waits. */
  enabled: boolean;
  chats: WaitingChatDTO[];
  /** There are more: ask again after answering these. Always false for who
   *  cannot send, because nothing is reserved and the same ones come back. */
  hasMore: boolean;
}

/** A page of messages. Pass `nextBefore` as `before` for the older page;
 *  `null` means there is none. */
export interface ChatMessagesPageDTO {
  messages: ChatMessageDTO[];
  nextBefore: string | null;
  /** Official only, as in `ChatDTO`: it is as new as the messages. */
  windowClosesAt: string | null;
  /** To count the time left without trusting the clock of the browser. */
  serverTime: string;
}

/** `POST /devices/:id/chats/read` 200. */
export interface MarkChatReadResponseDTO {
  /** How many messages were marked. */
  read: number;
}
