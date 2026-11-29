import { Chat } from "../entity/chat.entity";
import { ChatMessage } from "../entity/chat-message.entity";

/** A position in a chat, newest to oldest. The id breaks a tie between messages
 *  of the same second, so none is skipped or repeated. */
export interface MessagePosition {
  sentAt: Date;
  id: string;
}

export interface ListMessagesFilter {
  /** Every chat of the device when absent. */
  chatJid?: string | undefined;
  /** Only messages older than this position. */
  before?: MessagePosition | undefined;
  limit: number;
}

/**
 * The inbox the connector writes. Nothing here creates or changes a message.
 *
 * The rows have no `account_id`: their tenant is the device. Every method but
 * the purge takes a `deviceId` that the CALLER has already resolved with
 * `IDevicesRepository.findById(accountId, deviceId)`. Never pass one that came
 * straight from a request.
 */
export interface IConversationsRepository {
  findChat(deviceId: string, jid: string): Promise<Chat | null>;
  /** `phone` is digits only. */
  findChatByPhone(deviceId: string, phone: string): Promise<Chat | null>;
  /** Most recent first. `search` matches the name, or the phone by its digits. */
  listChats(
    deviceId: string,
    options: { search?: string | undefined; limit: number },
  ): Promise<Chat[]>;
  /** The newest message of each chat that has one stored, in any order. */
  findLastMessages(
    deviceId: string,
    chatJids: string[],
  ): Promise<ChatMessage[]>;
  findMessage(deviceId: string, id: string): Promise<ChatMessage | null>;
  findMessages(deviceId: string, ids: string[]): Promise<ChatMessage[]>;
  /** Newest first. */
  listMessages(
    deviceId: string,
    filter: ListMessagesFilter,
  ): Promise<ChatMessage[]>;

  // ── System-triggered (no tenant scope; never reachable from a request) ───
  /** Deletes old messages of every account. Chats stay: they are how the
   *  first-contact limit knows who has already written. */
  purgeMessages(before: Date): Promise<number>;
}
