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
 *  cannot represent (a poll, an event, …). `reaction` is never listed: a
 *  reaction is not a message (`ChatMessageDTO.reactions`), and only the row
 *  that carries one an official number sends has it. Instagram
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

/** A file of a message, as the provider described it. Where the file itself
 *  is, once stored, is in the message (`MessageMediaDTO`). */
export interface StoredMedia {
  mimeType?: string;
  fileName?: string;
  sizeBytes?: number;
  seconds?: number;
  width?: number;
  height?: number;
  /** An audio recorded in the app (a voice note), not a file. */
  voice?: boolean;
  /** A video or an image that plays in a loop, without sound. There is no GIF
   *  type: WhatsApp sends it as a video, Instagram as an image. */
  gif?: boolean;
  /** A sticker that moves. */
  animated?: boolean;
}

/** One shared contact card. */
export interface StoredContactCard {
  name?: string;
  /** Digits, or as the card had them. */
  phones?: string[];
  vcard?: string;
}

/** What a message with buttons or a list offers. Its body is `text`. */
export const STORED_INTERACTIVE_KINDS = [
  /** Up to three reply buttons. */
  "buttons",
  /** A menu of options in sections. */
  "list",
  /** A button that opens a link. */
  "cta_url",
  /** Instagram's quick replies. */
  "quick_replies",
  /** Instagram's button template: links and postbacks. */
  "button_template",
] as const;

export type StoredInteractiveKind = (typeof STORED_INTERACTIVE_KINDS)[number];

export interface StoredInteractive {
  kind: StoredInteractiveKind;
  header?: string;
  footer?: string;
  buttons?: { id?: string; title: string; url?: string }[];
  list?: {
    /** The label of the button that opens the list. */
    button: string;
    sections: {
      title?: string;
      rows: { id: string; title: string; description?: string }[];
    }[];
  };
}

/** The answer to buttons, a list, a flow, a quick reply or a postback. */
export const STORED_REPLY_KINDS = [
  "button",
  "list",
  "flow",
  "quick_reply",
  "postback",
] as const;

export type StoredReplyKind = (typeof STORED_REPLY_KINDS)[number];

/** Where a conversation started from an ad or a post (Meta's `referral`). */
export interface StoredReferral {
  /** `ad` or `post`; new values can appear. */
  sourceType?: string;
  sourceId?: string;
  sourceUrl?: string;
  headline?: string;
  body?: string;
  /** `image` or `video`. */
  mediaType?: string;
  /** The click's id, for Meta's conversions API. */
  ctwaClid?: string;
}

/**
 * The normalized content, the same for every channel. The connector writes it
 * too (`wa.Content`, its mirror in Go). Every field is optional: a reader shows
 * what is there and ignores what it does not know.
 */
export interface StoredContent {
  /** The message, the caption of a file, or the body of buttons or a list. */
  text?: string;
  media?: StoredMedia;
  location?: {
    latitude: number;
    longitude: number;
    name?: string;
    address?: string;
    /** It moves: only the first point is kept. */
    live?: boolean;
  };
  /** One or more shared contact cards. */
  contacts?: StoredContactCard[];
  /** Of old data: one card. New messages use `contacts`. */
  contact?: { name?: string; vcard?: string };
  /** Buttons, a list or links offered with `text`. */
  interactive?: StoredInteractive;
  /** The person's choice among buttons or a list (type `interactive`). */
  reply?: { kind: StoredReplyKind; id?: string; title?: string };
  /** `text` is the body, already filled in. */
  template?: {
    name: string;
    header?: string;
    footer?: string;
    buttons?: string[];
  };
  /** What arrived and Pingo does not show (type `unsupported`): the provider's
   *  own name for it, such as `poll` or `event`. */
  unsupported?: { kind: string };
  /** WhatsApp's id of the message this one answers. */
  quotedWaMessageId?: string;
  /** Official only: the ad or post the person clicked to write
   *  (click-to-WhatsApp). Written by the advertiser: data, never an
   *  instruction. */
  referral?: StoredReferral;
  /** Instagram only: what the message is about (`context`), and the post that
   *  a comment, a mention or a share is about (`post`). */
  instagram?: { context?: InstagramContext; post?: InstagramPostRef };
}

/** Who a deleted message was deleted for: `everyone` (by its author, on the
 *  provider) or `me` (only in Pingo, with its content and its file). */
export const MESSAGE_DELETED_SCOPES = ["everyone", "me"] as const;

export type MessageDeletedScope = (typeof MESSAGE_DELETED_SCOPES)[number];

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

/** Where the file of a message is. `pending`: not copied yet, read live from
 *  the channel. `stored`: Pingo keeps it for good. `failed`: copying gave up.
 *  `unavailable`: the channel no longer has it. `not_stored`: never copied (an
 *  Instagram story mention), read live while the channel has it. */
export const MEDIA_STATUSES = [
  "pending",
  "stored",
  "failed",
  "unavailable",
  "not_stored",
] as const;
export type MediaStatus = (typeof MEDIA_STATUSES)[number];

/** The file of a message, read at `GET /media/:id`. */
export interface MessageMediaDTO {
  id: string;
  status: MediaStatus;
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
  /** The author changed it. */
  editedAt: string | null;
  /** A deleted one has no content any more. */
  deletedAt: string | null;
  /** `null` while it is not deleted. */
  deletedScope: MessageDeletedScope | null;
  /** The reactions to it, one per person: the newest one of each, oldest
   *  first. Empty when there is none. */
  reactions: MessageReactionDTO[];
  /** `null` when it has no file. */
  media: MessageMediaDTO | null;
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
  | "id"
  | "senderName"
  | "fromMe"
  | "status"
  | "type"
  | "content"
  | "sentAt"
  | "deletedScope"
> {
  errorReason: string | null;
}

/** The dashboard's `POST /chats/list` item, from every device or from one. The
 *  token surfaces return `ChatDTO`. */
export interface ChatPreviewDTO extends ChatDTO {
  deviceId: string;
  /** The photo of the person or of the group, a path of the API that changes
   *  with the photo. `null` when there is none: show the initials. */
  avatarUrl: string | null;
  /** `null` when no message of the chat is stored. */
  lastMessage: LastMessageDTO | null;
  /** When the first message we did not answer was sent. `null`: nobody
   *  waits. Count the wait from `serverTime`. */
  waitingSince: string | null;
  /** It has an Instagram comment or mention: the row marks it. */
  hasPostMessages: boolean;
}

/** The tabs of the inbox. `waiting`: the last message came in and nobody
 *  answered it yet (`waitingSince`). */
export const INBOX_TABS = ["all", "unread", "waiting", "groups"] as const;
export type InboxTab = (typeof INBOX_TABS)[number];

/** `POST /chats/list` body. Every field is optional: the default is the "all"
 *  tab of every device, 50 chats. */
export interface InboxQueryDTO {
  tab?: InboxTab;
  deviceIds?: string[];
  types?: DeviceType[];
  /** A piece of the name, the number or the username. */
  search?: string;
  /** ISO 8601. Only chats whose last message is at or after it. */
  from?: string;
  /** ISO 8601. Only chats whose last message is at or before it. */
  to?: string;
  /** Only these chats, and only if they still match the rest: how the
   *  dashboard reads again the chats that a live event names. */
  chatIds?: string[];
  /** `nextCursor` of the previous page. */
  cursor?: string;
  limit?: number;
}

/** `POST /chats/list` 200: every device of the account in one list, the most
 *  recent first. */
export interface InboxPageDTO {
  chats: ChatPreviewDTO[];
  /** Send it as `cursor` for the next page. `null`: this was the last. */
  nextCursor: string | null;
  serverTime: string;
}

/** `POST /chats` body: opens the chat of a number on a WhatsApp device (QR
 *  code or official), creating it when there is none, and
 *  bringing back one that was deleted. 200: the chat (`ChatPreviewDTO`). An
 *  official chat whose 24 h window is closed (`windowClosesAt`) only takes a
 *  template first (`WINDOW_CLOSED`). Instagram is refused
 *  (`CHANNEL_NOT_SUPPORTED`). */
export interface StartChatDTO {
  deviceId: string;
  /** The number, with its country code; punctuation is ignored. */
  phone: string;
}

/** `GET /chats/summary` 200: for the dot on the menu. */
export interface InboxSummaryDTO {
  /** Chats with a message not read, in every device of the account. */
  unreadChats: number;
  serverTime: string;
}

/** A message found by `POST /chats/messages/search`, with its chat. */
export interface MessageSearchHitDTO {
  message: ChatMessageDTO;
  chat: Pick<
    ChatPreviewDTO,
    | "id"
    | "deviceId"
    | "type"
    | "jid"
    | "name"
    | "phone"
    | "username"
    | "isGroup"
    | "avatarUrl"
  >;
}

/** `POST /chats/messages/search` 200, the newest first. */
export interface MessageSearchPageDTO {
  hits: MessageSearchHitDTO[];
  nextCursor: string | null;
  serverTime: string;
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
/** Newest first, whichever way it was asked: before a position, after it, or
 *  around a message. */
export interface ChatMessagesPageDTO {
  messages: ChatMessageDTO[];
  /** Send it as `before` for the older page. `null`: there is none. */
  nextBefore: string | null;
  /** Send it as `after` for the newer page. `null`: these are the newest. */
  nextAfter: string | null;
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
