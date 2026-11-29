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
import { makeChatMessageProps } from "./chat.factory";

/** In-memory inbox for specs. The `add*` methods play the connector. */
export class InMemoryConversationsRepository implements IConversationsRepository {
  private readonly chats: ChatProps[] = [];
  private readonly messages: ChatMessageProps[] = [];

  addChat(
    overrides: Partial<ChatProps> & Pick<ChatProps, "deviceId" | "jid">,
  ): void {
    this.chats.push({
      phone: null,
      name: null,
      isGroup: overrides.jid.endsWith("@g.us"),
      lastMessageAt: new Date("2025-01-01"),
      lastInboundAt: new Date("2025-01-01"),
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
            chatJid: chat.jid,
            limit: 1,
          });
          if (!last) return new ChatPreview(chat, null);
          const { id, senderName, fromMe, status, type, content } =
            last.toJSON();
          return new ChatPreview(chat, {
            id,
            senderName,
            fromMe,
            status,
            type,
            content,
            sentAt: last.sentAt,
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
    { chatJid, before, limit }: ListMessagesFilter,
  ): Promise<ChatMessage[]> {
    const order = (a: { sentAt: Date; id: string }, b: typeof a): number =>
      b.sentAt.getTime() - a.sentAt.getTime() || (a.id < b.id ? 1 : -1);
    return this.messages
      .filter(
        (message) =>
          message.deviceId === deviceId &&
          (chatJid === undefined || message.chatJid === chatJid) &&
          (!before ||
            message.sentAt < before.sentAt ||
            (message.sentAt.getTime() === before.sentAt.getTime() &&
              message.id < before.id)),
      )
      .sort(order)
      .slice(0, limit)
      .map((props) => new ChatMessage(props));
  }

  async purgeMessages(): Promise<number> {
    return 0;
  }

  private chat(matches: (chat: ChatProps) => boolean): Chat | null {
    const props = this.chats.find(matches);
    return props ? new Chat(props) : null;
  }
}
