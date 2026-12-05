import type { DeviceType, InboxTab } from "@pingo/shared-types";
import type { ReadReceiptTarget } from "../provider/channel.interface";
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
  /** Only chats whose last message is in this range, both ends included. */
  from?: Date | undefined;
  to?: Date | undefined;
  /** Only these chats, when they match the rest of the filter. Read by its
   *  id, a chat with no message yet ("Nova conversa") is found too; no list
   *  has it until its first message. */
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
 * `instagram` write it: nothing here creates a message, and only Pingo's own
 * state of one (deleted for me, read by us) changes here. A message
 * comes with its reactions (its `reaction` rows), read for the whole page in one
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
  /**
   * "Apagar conversa": the chat leaves every list, search and count of the
   * account; its messages stay, and a new message, in or out,
   * brings it back (`recordChatActivity`). Its inbound messages are read (in
   * Pingo only, no receipt) and nobody waits in it any more, so it comes back
   * with no old badge. A message newer than `now` that landed meanwhile wins:
   * the chat stays (true). False when the account has no such chat; one
   * already deleted stays as it was (true).
   */
  deleteChat(accountId: string, chatId: string, now: Date): Promise<boolean>;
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
   * it said, and its file goes (the media loop deletes it). Only in Pingo: the
   * other person still has it.
   */
  deleteForMe(
    accountId: string,
    deviceId: string,
    id: string,
    now: Date,
  ): Promise<"deleted" | "already" | "missing">;
  /**
   * Marks as read, at `now`, every inbound message of the chat that is not
   * read yet, in one transaction (the trigger recounts `unread_count`).
   * Pingo's read state: no provider is asked. Returns how many.
   */
  markChatRead(
    accountId: string,
    deviceId: string,
    chatId: string,
    now: Date,
  ): Promise<number>;
  /** Not the deleted ones, whose words are gone. */
  searchMessages(
    accountId: string,
    filter: SearchMessagesFilter,
  ): Promise<ChatMessage[]>;

  // ── System-triggered (no tenant scope; never reachable from a request) ───
  /** Empties `raw` of the messages of every account created before `before`
   *  whose file is already settled (stored, gone, or never kept), or that have
   *  none (P15). The connector can no longer quote them nor answer a retry.
   *  Empties what a send sent too (`outgoing`), once it is settled: it cannot
   *  be sent again from then on. Returns how many. */
  clearRawInternal(before: Date): Promise<number>;
  /**
   * The sends to Meta that a request left PENDING before `before`: the API
   * stopped between saving them and saving what Meta said, so nobody knows
   * whether they left. They become FAILED (`interrupted`) and are never sent
   * again by themselves. The unofficial devices' sends are the connector's.
   * Returns how many.
   */
  failInterruptedSendsInternal(before: Date, now: Date): Promise<number>;
  /** The chat and its inbound messages that one mark read: `read_at` is
   *  exactly `readAt` (at most `limit`, the newest first, only those with a
   *  provider id). Null when the chat is gone or none is left. */
  readReceiptTargetInternal(
    chatId: string,
    readAt: Date,
    limit: number,
  ): Promise<(ReadReceiptTarget & { deviceType: DeviceType }) | null>;
}
