import type {
  Chat,
  ChatMessagesPage,
  MarkChatReadResult,
} from "@/modules/conversations/domain/entities/Conversation";

export interface ConversationRepository {
  listChats(
    deviceId: string,
    search: string,
    signal?: AbortSignal,
  ): Promise<Chat[]>;
  /** Newest first. `before` is the previous page's `nextBefore`. */
  listMessages(
    deviceId: string,
    chatJid: string,
    before: string | null,
    signal?: AbortSignal,
  ): Promise<ChatMessagesPage>;
  /** Sends the read receipts of the conversation. */
  markRead(deviceId: string, chatJid: string): Promise<MarkChatReadResult>;
  /** Fetches the file from WhatsApp. */
  downloadMedia(deviceId: string, messageId: string): Promise<Blob>;
}
