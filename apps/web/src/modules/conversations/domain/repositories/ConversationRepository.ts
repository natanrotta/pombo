import type {
  Chat,
  ChatMessagesPage,
  ChatRef,
  InboxFilter,
  InboxPage,
  InboxSummary,
  MarkChatReadResult,
} from "@/modules/conversations/domain/entities/Conversation";

export interface ConversationRepository {
  /** A page of the inbox. `cursor` is the previous page's `nextCursor`. */
  /** A page of the inbox (`limit`: 50 by default, at most 100). */
  listInbox(
    filter: InboxFilter,
    cursor: string | null,
    signal?: AbortSignal,
    limit?: number,
  ): Promise<InboxPage>;
  /** These chats as they are now, the ones that still match the filter. */
  findInboxChats(
    filter: InboxFilter,
    chatIds: readonly string[],
    signal?: AbortSignal,
  ): Promise<Chat[]>;
  /** The unread chats of every device of the account. */
  getSummary(signal?: AbortSignal): Promise<InboxSummary>;
  /** 20 messages, newest first. `before` is the previous page's
   *  `nextBefore`. */
  listMessages(
    deviceId: string,
    chatId: string,
    before: string | null,
    signal?: AbortSignal,
  ): Promise<ChatMessagesPage>;
  /** Sends the read receipts of the conversation. */
  markRead(chat: ChatRef): Promise<MarkChatReadResult>;
  /** Fetches the file from WhatsApp. */
  downloadMedia(
    chat: Pick<ChatRef, "deviceId" | "type">,
    messageId: string,
  ): Promise<Blob>;
}
