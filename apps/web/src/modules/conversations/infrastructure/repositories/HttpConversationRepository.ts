import { httpClient } from "@/core/http/httpClient";
import type { ConversationRepository } from "@/modules/conversations/domain/repositories/ConversationRepository";
import type {
  Chat,
  ChatMessagesPage,
  MarkChatReadResult,
} from "@/modules/conversations/domain/entities/Conversation";

const MESSAGES_PAGE_SIZE = 20;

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
    chatJid: string,
    before: string | null,
    signal?: AbortSignal,
  ): Promise<ChatMessagesPage> {
    return httpClient.post<never, ChatMessagesPage>(
      `/devices/${deviceId}/chats/messages`,
      {
        chatJid,
        limit: MESSAGES_PAGE_SIZE,
        ...(before ? { before } : {}),
      },
      { signal },
    );
  }

  markRead(deviceId: string, chatJid: string): Promise<MarkChatReadResult> {
    return httpClient.post<never, MarkChatReadResult>(
      `/devices/${deviceId}/chats/read`,
      { chatJid },
    );
  }

  downloadMedia(deviceId: string, messageId: string): Promise<Blob> {
    return httpClient.get<never, Blob>(
      `/devices/${deviceId}/chats/media/${messageId}`,
      // WhatsApp can take longer than a normal request to deliver a file.
      { responseType: "blob", timeout: 90_000 },
    );
  }
}
