import type { DeviceType, InboxTab } from "@pingo/shared-types";
import { Chat } from "../entity/chat.entity";
import { ChatMessage } from "../entity/chat-message.entity";
import { ChatPreview } from "../entity/chat-preview.entity";
import type { PagePosition } from "../value-object/page-cursor";

/** A position in a chat, newest to oldest. The id breaks a tie between messages
 *  of the same second, so none is skipped or repeated. */
export interface MessagePosition {
  sentAt: Date;
  id: string;
}

export interface ListChatsFilter {
  /** Matches the name, the username, or the phone by its digits. */
  search?: string | undefined;
  limit: number;
}

export interface ListMessagesFilter {
  /** Every chat of the device when absent. */
  chatId?: string | undefined;
  /** Only messages older than this position. */
  before?: MessagePosition | undefined;
  /** Only messages newer than this position: then the oldest of them come,
   *  still newest first. Never with `before`. */
  after?: MessagePosition | undefined;
  limit: number;
}

/** The dashboard's inbox: the chats with something in them, the most recent
 *  first (`last_message_at`, then `id`). */
export interface InboxFilter {
  /** Every device of the account when absent. */
  deviceIds?: string[] | undefined;
  types?: DeviceType[] | undefined;
  tab: InboxTab;
  /** A piece of the name, the number or the username. */
  search?: string | undefined;
  /** Only these chats, when they match the rest of the filter. */
  chatIds?: string[] | undefined;
  /** Only chats after this one in the list. */
  after?: PagePosition | undefined;
  limit: number;
}

export interface InboxPage {
  chats: ChatPreview[];
  /** Where the next page starts, as the list was read (a chat may have moved
   *  up since); null when there is none. */
  next: PagePosition | null;
}

/** The words of the messages (`message_search_idx`), the newest first. */
export interface SearchMessagesFilter {
  /** Every device of the account when absent. */
  deviceIds?: string[] | undefined;
  chatId?: string | undefined;
  /** A full-text query of whole words and prefixes (`toPrefixQuery`). */
  query: string;
  before?: MessagePosition | undefined;
  limit: number;
}

/**
 * The inbox of every type of device. The connector, `whatsapp-official` and
 * `instagram` write it: nothing here creates or changes a message. A message
 * comes with its reactions (`message_reaction`), read for the whole page in one
 * query.
 *
 * The tenant of a row is its account. Every method takes the account id and
 * the device id(s) that the CALLER has already resolved with
 * `IDevicesRepository`, by that account, and reads only the rows of both.
 * Never pass a device id that came straight from a request.
 */
export interface IConversationsRepository {
  /** By WhatsApp's id, which only an unofficial chat has. */
  findChat(
    accountId: string,
    deviceId: string,
    jid: string,
  ): Promise<Chat | null>;
  findChatById(
    accountId: string,
    deviceId: string,
    id: string,
  ): Promise<Chat | null>;
  findChatsById(
    accountId: string,
    deviceId: string,
    ids: string[],
  ): Promise<Chat[]>;
  /** `phone` is digits only. */
  findChatByPhone(
    accountId: string,
    deviceId: string,
    phone: string,
  ): Promise<Chat | null>;
  /** Most recent first. */
  listChats(
    accountId: string,
    deviceId: string,
    filter: ListChatsFilter,
  ): Promise<Chat[]>;
  /** The chats of the account, with the newest message of each. It never
   *  reads the messages: each chat has a copy. */
  listInbox(accountId: string, filter: InboxFilter): Promise<InboxPage>;
  findChatPreviews(
    accountId: string,
    chatIds: string[],
  ): Promise<ChatPreview[]>;
  /** The chats with a message not read, in every device of the account. */
  countUnreadChats(accountId: string): Promise<number>;
  findMessage(
    accountId: string,
    deviceId: string,
    id: string,
  ): Promise<ChatMessage | null>;
  findMessages(
    accountId: string,
    deviceId: string,
    ids: string[],
  ): Promise<ChatMessage[]>;
  /** Newest first. */
  listMessages(
    accountId: string,
    deviceId: string,
    filter: ListMessagesFilter,
  ): Promise<ChatMessage[]>;
  /**
   * "Delete for me" (D9): the message keeps its place in the chat without what
   * it said, and its file goes (`message_media_revoke`). Only in Pingo: the
   * other person still has it.
   */
  deleteForMe(
    accountId: string,
    deviceId: string,
    id: string,
    now: Date,
  ): Promise<"deleted" | "already" | "missing">;
  /** Not the deleted ones, whose words are gone. */
  searchMessages(
    accountId: string,
    filter: SearchMessagesFilter,
  ): Promise<ChatMessage[]>;

  // ── System-triggered (no tenant scope; never reachable from a request) ───
  /** Empties `raw` of the messages of every account created before `before`
   *  whose file is already settled (stored, gone, or never kept), or that have
   *  none (P15). The connector can no longer quote them nor answer a retry.
   *  Returns how many. */
  clearRawInternal(before: Date): Promise<number>;
}
