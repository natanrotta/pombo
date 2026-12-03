import type {
  Chat,
  ChatMessage,
  ChatMessagesPage,
  ChatRef,
  DeleteScope,
  InboxFilter,
  InboxPage,
  InboxSummary,
  MarkChatReadResult,
  QueuedAction,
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
  /** "Nova conversa": the chat of a number on a WhatsApp device (QR code or
   *  official), found or created, as the inbox lists it. */
  startChat(deviceId: string, phone: string): Promise<Chat>;
  /** "Apagar conversa", in Pingo only: the chat leaves the inbox until a new
   *  message brings it back. */
  deleteChat(chatId: string): Promise<void>;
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
  /** One message of the chat, as it is now; `null` when it is gone (deleted
   *  for this account, or cleaned up). */
  findMessage(
    deviceId: string,
    chatId: string,
    messageId: string,
    signal?: AbortSignal,
  ): Promise<ChatMessage | null>;
  /** Sends the read receipts of the conversation. */
  markRead(chat: ChatRef): Promise<MarkChatReadResult>;
  /** Reacts to a message of a chat, in any channel; `""` takes ours back.
   *  Queued like a send; a repeated key returns the first one. */
  react(
    deviceId: string,
    messageId: string,
    emoji: string,
    idempotencyKey: string,
  ): Promise<QueuedAction>;
  /** Deletes a message: for me it is done (`null`); for everyone it is
   *  queued like a send. */
  deleteMessage(
    deviceId: string,
    messageId: string,
    scope: DeleteScope,
    idempotencyKey: string,
  ): Promise<QueuedAction | null>;
}
