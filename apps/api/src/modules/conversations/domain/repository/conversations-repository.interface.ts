import { Chat } from "../entity/chat.entity";
import { ChatMessage } from "../entity/chat-message.entity";
import { ChatPreview } from "../entity/chat-preview.entity";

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
  limit: number;
}

/**
 * The inbox of every type of device. The connector, `whatsapp-official` and
 * `instagram` write it: nothing here creates or changes a message. A message
 * comes with its reactions (`message_reaction`), read for the whole page in one
 * query.
 *
 * The tenant of a row is its device. Every method but the purge takes one or
 * more device ids that the CALLER has already resolved with
 * `IDevicesRepository`, by account. Never pass one that came straight from a
 * request.
 */
export interface IConversationsRepository {
  /** By WhatsApp's id, which only an unofficial chat has. */
  findChat(deviceId: string, jid: string): Promise<Chat | null>;
  findChatById(deviceId: string, id: string): Promise<Chat | null>;
  findChatsById(deviceId: string, ids: string[]): Promise<Chat[]>;
  /** `phone` is digits only. */
  findChatByPhone(deviceId: string, phone: string): Promise<Chat | null>;
  /** Most recent first. */
  listChats(deviceId: string, filter: ListChatsFilter): Promise<Chat[]>;
  /** The same, from several devices together and with the newest message of
   *  each chat. It never reads the messages: each chat has a copy. */
  listChatPreviews(
    deviceIds: string[],
    filter: ListChatsFilter,
  ): Promise<ChatPreview[]>;
  findMessage(deviceId: string, id: string): Promise<ChatMessage | null>;
  findMessages(deviceId: string, ids: string[]): Promise<ChatMessage[]>;
  /** Newest first. */
  listMessages(
    deviceId: string,
    filter: ListMessagesFilter,
  ): Promise<ChatMessage[]>;

  // ── System-triggered (no tenant scope; never reachable from a request) ───
  /** Deletes old messages of every account, and so their copies in the chats
   *  (by the trigger `message_sync_chat`), and the reactions that did not
   *  change since then. What the connector is using at that moment stays for
   *  the next run. Chats stay: they are how the first-contact limit knows who
   *  has already written. Returns how many messages. */
  purgeMessages(before: Date): Promise<number>;
}
