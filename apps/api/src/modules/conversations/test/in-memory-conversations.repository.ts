import {
  Chat,
  type ChatProps,
} from "@modules/conversations/domain/entity/chat.entity";
import {
  ChatMessage,
  type ChatMessageProps,
} from "@modules/conversations/domain/entity/chat-message.entity";
import { ChatPreview } from "@modules/conversations/domain/entity/chat-preview.entity";
import type {
  IConversationsRepository,
  ListChatsFilter,
  ListMessagesFilter,
} from "@modules/conversations/domain/repository/conversations-repository.interface";
import { chatIdOf, makeChatMessageProps } from "./chat.factory";

/** In-memory inbox for specs. The `add*` methods play the connector. */
export class InMemoryConversationsRepository implements IConversationsRepository {
  private readonly chats: ChatProps[] = [];
  private readonly messages: ChatMessageProps[] = [];

  addChat(
    overrides: Partial<ChatProps> & Pick<ChatProps, "deviceId" | "jid">,
  ): void {
    this.chats.push({
      id: chatIdOf(overrides.jid),
      type: "WHATSAPP",
      phone: null,
      name: null,
      username: null,
      isGroup: overrides.jid?.endsWith("@g.us") ?? false,
      lastMessageAt: new Date("2025-01-01"),
      lastInboundAt: new Date("2025-01-01"),
      unreadCount: 0,
      windowClosesAt: null,
      ...overrides,
    });
  }

  addMessage(
    overrides: Partial<ChatMessageProps> &
      Pick<ChatMessageProps, "deviceId" | "chatJid">,
  ): ChatMessage {
    const props = makeChatMessageProps(overrides);
    this.messages.push(props);
    return new ChatMessage(props);
  }

  async findChat(deviceId: string, jid: string): Promise<Chat | null> {
    return this.chat((chat) => chat.deviceId === deviceId && chat.jid === jid);
  }

  async findChatById(deviceId: string, id: string): Promise<Chat | null> {
    return (await this.findChatsById(deviceId, [id]))[0] ?? null;
  }

  async findChatsById(deviceId: string, ids: string[]): Promise<Chat[]> {
    return this.chats
      .filter((chat) => chat.deviceId === deviceId && ids.includes(chat.id))
      .map((props) => new Chat(props));
  }

  async findChatByPhone(deviceId: string, phone: string): Promise<Chat | null> {
    return this.chat(
      (chat) => chat.deviceId === deviceId && chat.phone === phone,
    );
  }

  async listChats(deviceId: string, options: ListChatsFilter): Promise<Chat[]> {
    const search = options.search?.toLowerCase() ?? "";
    return this.chats
      .filter(
        (chat) =>
          chat.deviceId === deviceId &&
          `${chat.name ?? ""} ${chat.phone ?? ""}`
            .toLowerCase()
            .includes(search),
      )
      .slice(0, options.limit)
      .map((props) => new Chat(props));
  }

  async listChatPreviews(
    deviceIds: string[],
    { limit, ...filter }: ListChatsFilter,
  ): Promise<ChatPreview[]> {
    const chats = await Promise.all(
      deviceIds.map((id) => this.listChats(id, { ...filter, limit })),
    );
    return Promise.all(
      chats
        .flat()
        .slice(0, limit)
        .map(async (chat) => {
          const [last] = await this.listMessages(chat.deviceId, {
            chatId: chat.id,
            limit: 1,
          });
          if (!last) return new ChatPreview(chat, null);
          const {
            id,
            senderName,
            fromMe,
            status,
            type,
            content,
            error,
            deletedScope,
          } = last.toJSON();
          return new ChatPreview(chat, {
            id,
            senderName,
            fromMe,
            status,
            type,
            content,
            sentAt: last.sentAt,
            errorReason: error?.reason ?? null,
            deletedScope,
          });
        }),
    );
  }

  async findMessage(deviceId: string, id: string): Promise<ChatMessage | null> {
    return (await this.findMessages(deviceId, [id]))[0] ?? null;
  }

  async findMessages(deviceId: string, ids: string[]): Promise<ChatMessage[]> {
    return this.messages
      .filter(
        (message) => message.deviceId === deviceId && ids.includes(message.id),
      )
      .map((props) => new ChatMessage(props));
  }

  async listMessages(
    deviceId: string,
    { chatId, before, limit }: ListMessagesFilter,
  ): Promise<ChatMessage[]> {
    const order = (a: { sentAt: Date; id: string }, b: typeof a): number =>
      b.sentAt.getTime() - a.sentAt.getTime() || (a.id < b.id ? 1 : -1);
    return this.messages
      .filter(
        (message) =>
          message.deviceId === deviceId &&
          (chatId === undefined || message.chatId === chatId) &&
          (!before ||
            message.sentAt < before.sentAt ||
            (message.sentAt.getTime() === before.sentAt.getTime() &&
              message.id < before.id)),
      )
      .sort(order)
      .slice(0, limit)
      .map((props) => new ChatMessage(props));
  }

  async clearRawInternal(): Promise<number> {
    return 0;
  }

  private chat(matches: (chat: ChatProps) => boolean): Chat | null {
    const props = this.chats.find(matches);
    return props ? new Chat(props) : null;
  }
}
