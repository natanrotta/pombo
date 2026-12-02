import { httpClient } from "@/core/http/httpClient";
import type { ConversationRepository } from "@/modules/conversations/domain/repositories/ConversationRepository";
import type {
  Chat,
  ChatMessagesPage,
  ChatRef,
  MarkChatReadResult,
} from "@/modules/conversations/domain/entities/Conversation";

const MESSAGES_PAGE_SIZE = 20;

/** The API module of each of Meta's types: the same routes under each one. */
const META_PREFIX = {
  WHATSAPP_OFFICIAL: "/official",
  INSTAGRAM: "/instagram",
} as const;

// The reads are POSTs, so no number or searched text ends up in a URL.
export class HttpConversationRepository implements ConversationRepository {
  listChats(
    deviceId: string,
    search: string,
    signal?: AbortSignal,
  ): Promise<Chat[]> {
    return httpClient.post<never, Chat[]>(
      "/chats/list",
      { ...(deviceId ? { deviceId } : {}), ...(search ? { search } : {}) },
      { signal },
    );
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

  downloadMedia(
    { deviceId, type }: Pick<ChatRef, "deviceId" | "type">,
    messageId: string,
  ): Promise<Blob> {
    return httpClient.get<never, Blob>(
      type === "WHATSAPP"
        ? `/devices/${deviceId}/chats/media/${messageId}`
        : `${META_PREFIX[type]}/devices/${deviceId}/media/${messageId}`,
      // WhatsApp can take longer than a normal request to deliver a file.
      { responseType: "blob", timeout: 90_000 },
    );
  }
}
