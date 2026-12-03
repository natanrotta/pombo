import type { InboxPageDTO } from "@pingo/shared-types";
import { httpClient } from "@/core/http/httpClient";
import type { ConversationRepository } from "@/modules/conversations/domain/repositories/ConversationRepository";
import type {
  Chat,
  ChatMessagesPage,
  ChatRef,
  InboxSummary,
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
  // The first page of the inbox: paging and tabs arrive with the new list (E22).
  async listChats(
    deviceId: string,
    search: string,
    signal?: AbortSignal,
  ): Promise<Chat[]> {
    const page = await httpClient.post<never, InboxPageDTO>(
      "/chats/list",
      {
        ...(deviceId ? { deviceIds: [deviceId] } : {}),
        ...(search ? { search } : {}),
        limit: 100,
      },
      { signal },
    );
    return page.chats;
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
