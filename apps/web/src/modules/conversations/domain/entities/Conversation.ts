/**
 * Inbox vocabulary. The wire contract is declared once in
 * `@pingo/shared-types`. Every name and text here was written by somebody else:
 * render it as text only.
 */
import type {
  ChatPreviewDTO,
  ChatMessageDTO,
  ChatMessagesPageDTO,
  DeviceType,
  InboxPageDTO,
  InboxSummaryDTO,
  InboxTab,
  MarkChatReadResponseDTO,
  MessageDeletedScope,
  SentMessageResponseDTO,
} from "@pingo/shared-types";

export type { InboxTab } from "@pingo/shared-types";

/** Known everywhere by its `id`. The `jid` only goes to unofficial sends. */
export type Chat = ChatPreviewDTO;
/** Enough to know which route acts on it. */
export type ChatRef = Pick<Chat, "id" | "deviceId" | "type" | "jid">;
export type ChatMessage = ChatMessageDTO;
export type ChatMessagesPage = ChatMessagesPageDTO;
export type MarkChatReadResult = MarkChatReadResponseDTO;
/** How many chats of the account have a message not read. */
export type InboxSummary = InboxSummaryDTO;
/** A page of the inbox, most recent first. */
export type InboxPage = InboxPageDTO;

/** "me" only in Pingo (every channel); "everyone" where the channel takes a
 *  message back. */
export type DeleteScope = MessageDeletedScope;
/** A reaction or a delete for everyone, queued like a send: `202`, NOT
 *  done. */
export type QueuedAction = SentMessageResponseDTO;

/** What the inbox shows: the same for every page of it. */
export interface InboxFilter {
  tab: InboxTab;
  /** Every device when empty. */
  deviceIds: readonly string[];
  /** Every channel when `null`. */
  channel: DeviceType | null;
  /** A piece of the name, the number or the username; empty for none. */
  search: string;
  /** ISO 8601: only chats whose last message is at or after it. */
  from: string | null;
  /** ISO 8601: only chats whose last message is at or before it. */
  to: string | null;
}
