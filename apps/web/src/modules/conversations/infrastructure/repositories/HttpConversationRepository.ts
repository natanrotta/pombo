import {
  type ChatPreviewDTO,
  ErrorCodes,
  type InboxPageDTO,
  type InboxQueryDTO,
  type StartChatDTO,
} from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { apiUrl } from "@/core/http/apiUrl";
import { httpClient } from "@/core/http/httpClient";
import type { ConversationRepository } from "@/modules/conversations/domain/repositories/ConversationRepository";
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

const MESSAGES_PAGE_SIZE = 20;
const INBOX_PAGE_SIZE = 50;
/** The longest search the API takes; what is typed past it does not count. */
const MAX_SEARCH_LENGTH = 100;
/** The most chats the API reads by id at once. */
const MAX_CHAT_IDS = 100;

const queryOf = ({
  tab,
  deviceIds,
  channel,
  search,
  from,
  to,
}: InboxFilter): InboxQueryDTO => ({
  tab,
  ...(deviceIds.length > 0 ? { deviceIds: [...deviceIds] } : {}),
  ...(channel ? { types: [channel] } : {}),
  ...(search ? { search: search.slice(0, MAX_SEARCH_LENGTH) } : {}),
  ...(from ? { from } : {}),
  ...(to ? { to } : {}),
});

/** The photo is a path of the API: the browser loads it by itself. */
const withAvatar = (chat: Chat): Chat =>
  chat.avatarUrl ? { ...chat, avatarUrl: apiUrl(chat.avatarUrl) } : chat;

/** The API module of each of Meta's types: the same routes under each one. */
const META_PREFIX = {
  WHATSAPP_OFFICIAL: "/official",
  INSTAGRAM: "/instagram",
} as const;

// The reads are POSTs, so no number or searched text ends up in a URL.
export class HttpConversationRepository implements ConversationRepository {
  async listInbox(
    filter: InboxFilter,
    cursor: string | null,
    signal?: AbortSignal,
    limit = INBOX_PAGE_SIZE,
  ): Promise<InboxPage> {
    const page = await httpClient.post<never, InboxPageDTO, InboxQueryDTO>(
      "/chats/list",
      {
        ...queryOf(filter),
        ...(cursor ? { cursor } : {}),
        limit,
      },
      { signal },
    );
    return { ...page, chats: page.chats.map(withAvatar) };
  }

  async findInboxChats(
    filter: InboxFilter,
    chatIds: readonly string[],
    signal?: AbortSignal,
  ): Promise<Chat[]> {
    const batches: string[][] = [];
    for (let i = 0; i < chatIds.length; i += MAX_CHAT_IDS) {
      batches.push(chatIds.slice(i, i + MAX_CHAT_IDS));
    }
    const pages = await Promise.all(
      batches.map((ids) =>
        httpClient.post<never, InboxPageDTO, InboxQueryDTO>(
          "/chats/list",
          { ...queryOf(filter), chatIds: ids, limit: ids.length },
          { signal },
        ),
      ),
    );
    return pages.flatMap((page) => page.chats.map(withAvatar));
  }

  async startChat(deviceId: string, phone: string): Promise<Chat> {
    // A POST: the number stays out of the URL.
    const chat = await httpClient.post<never, ChatPreviewDTO, StartChatDTO>(
      "/chats",
      { deviceId, phone },
    );
    return withAvatar(chat);
  }

  async deleteChat(chatId: string): Promise<void> {
    await httpClient.delete(`/chats/${chatId}`);
  }

  getSummary(signal?: AbortSignal): Promise<InboxSummary> {
    return httpClient.get<never, InboxSummary>("/chats/summary", { signal });
  }

  listMessages(
    deviceId: string,
    chatId: string,
    before: string | null,
    signal?: AbortSignal,
  ): Promise<ChatMessagesPage> {
    return httpClient.post<never, ChatMessagesPage>(
      `/devices/${deviceId}/chats/messages`,
      {
        chatId,
        limit: MESSAGES_PAGE_SIZE,
        ...(before ? { before } : {}),
      },
      { signal },
    );
  }

  async findMessage(
    deviceId: string,
    chatId: string,
    messageId: string,
    signal?: AbortSignal,
  ): Promise<ChatMessage | null> {
    try {
      // The page around a message, of one message: that one.
      const page = await httpClient.post<never, ChatMessagesPage>(
        `/devices/${deviceId}/chats/messages`,
        { chatId, around: messageId, limit: 1 },
        { signal },
      );
      return page.messages.find(({ id }) => id === messageId) ?? null;
    } catch (error) {
      if (
        error instanceof AppError &&
        error.code === ErrorCodes.MESSAGE_NOT_FOUND
      ) {
        return null;
      }
      throw error;
    }
  }

  markRead({ id, deviceId, type, jid }: ChatRef): Promise<MarkChatReadResult> {
    return type === "WHATSAPP"
      ? httpClient.post<never, MarkChatReadResult>(
          `/devices/${deviceId}/chats/read`,
          { chatJid: jid },
        )
      : httpClient.post<never, MarkChatReadResult>(
          `${META_PREFIX[type]}/devices/${deviceId}/chats/read`,
          { chatId: id },
        );
  }

  react(
    deviceId: string,
    messageId: string,
    emoji: string,
    idempotencyKey: string,
  ): Promise<QueuedAction> {
    return httpClient.post<never, QueuedAction>(
      `/devices/${deviceId}/chats/messages/${messageId}/reactions`,
      { emoji },
      { headers: { "Idempotency-Key": idempotencyKey } },
    );
  }

  async deleteMessage(
    deviceId: string,
    messageId: string,
    scope: DeleteScope,
    idempotencyKey: string,
  ): Promise<QueuedAction | null> {
    // A delete for me answers 204, with no body.
    const queued = await httpClient.delete<never, QueuedAction | "">(
      `/devices/${deviceId}/chats/messages/${messageId}`,
      {
        params: { for: scope },
        headers: { "Idempotency-Key": idempotencyKey },
      },
    );
    return queued || null;
  }
}
