import type {
  Chat,
  ChatMessagesPage,
  ChatRef,
  InboxSummary,
  MarkChatReadResult,
} from "@/modules/conversations/domain/entities/Conversation";

export interface ConversationRepository {
  /** From every device when `deviceId` is empty. */
  listChats(
    deviceId: string,
    search: string,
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
