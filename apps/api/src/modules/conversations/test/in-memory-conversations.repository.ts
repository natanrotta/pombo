import {
  Chat,
  type ChatProps,
} from "@modules/conversations/domain/entity/chat.entity";
import {
  ChatMessage,
  type ChatMessageProps,
} from "@modules/conversations/domain/entity/chat-message.entity";
import {
  ChatPreview,
  type InboxState,
} from "@modules/conversations/domain/entity/chat-preview.entity";
import type {
  IConversationsRepository,
  InboxFilter,
  InboxPage,
  ListChatsFilter,
  ListMessagesFilter,
  SearchMessagesFilter,
} from "@modules/conversations/domain/repository/conversations-repository.interface";
import { searchFold } from "@modules/conversations/domain/value-object/search-terms";
import { chatIdOf, makeChatMessageProps } from "./chat.factory";

type Owned<T> = T & { accountId: string };
type ChatRow = Owned<ChatProps> & Partial<InboxState>;

/** Drops the account, which the entities do not carry. */
const propsOf = <T>({ accountId: _accountId, ...props }: Owned<T>): T =>
  props as T;

const chatPropsOf = ({
  waitingSince: _waitingSince,
  hasPostMessages: _hasPostMessages,
  ...row
}: ChatRow): ChatProps => propsOf(row);

/** Newest first, the id breaking a tie. */
const newestFirst = (
  a: { sentAt: Date; id: string },
  b: { sentAt: Date; id: string },
): number => b.sentAt.getTime() - a.sentAt.getTime() || (a.id < b.id ? 1 : -1);

const isBefore = (
  message: { sentAt: Date; id: string },
  position: { sentAt: Date; id: string },
): boolean =>
  message.sentAt < position.sentAt ||
  (message.sentAt.getTime() === position.sentAt.getTime() &&
    message.id < position.id);

/** In-memory inbox for specs. The `add*` methods play the connector. A row
 *  belongs to the account given here unless the spec passes another `accountId`. */
export class InMemoryConversationsRepository implements IConversationsRepository {
  private readonly chats: ChatRow[] = [];
  private readonly messages: Owned<ChatMessageProps>[] = [];

  constructor(private readonly defaultAccountId = "account-1") {}

  addChat({
    accountId = this.defaultAccountId,
    ...overrides
  }: Partial<ChatProps & InboxState> &
    Pick<ChatProps, "deviceId" | "jid"> & { accountId?: string }): void {
    this.chats.push({
      accountId,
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

  addMessage({
    accountId = this.defaultAccountId,
    ...overrides
  }: Partial<ChatMessageProps> &
    Pick<ChatMessageProps, "deviceId" | "chatJid"> & {
      accountId?: string;
    }): ChatMessage {
    const props = makeChatMessageProps(overrides);
    this.messages.push({ ...props, accountId });
    return new ChatMessage(props);
  }

  async findChat(
    accountId: string,
    deviceId: string,
    jid: string,
  ): Promise<Chat | null> {
    return this.chat(
      (chat) =>
        chat.accountId === accountId &&
        chat.deviceId === deviceId &&
        chat.jid === jid,
    );
  }

  async findChatById(
    accountId: string,
    deviceId: string,
    id: string,
  ): Promise<Chat | null> {
    return (await this.findChatsById(accountId, deviceId, [id]))[0] ?? null;
  }

  async findChatsById(
    accountId: string,
    deviceId: string,
    ids: string[],
  ): Promise<Chat[]> {
    return this.chats
      .filter(
        (chat) =>
          chat.accountId === accountId &&
          chat.deviceId === deviceId &&
          ids.includes(chat.id),
      )
      .map((row) => new Chat(chatPropsOf(row)));
  }

  async findChatByPhone(
    accountId: string,
    deviceId: string,
    phone: string,
  ): Promise<Chat | null> {
    const matches = (chat: ChatRow) =>
      chat.accountId === accountId &&
      chat.deviceId === deviceId &&
      chat.phone === phone &&
      !chat.isGroup;
    // Like Prisma: the row where the person wrote comes first.
    return (
      this.chat((chat) => matches(chat) && chat.lastInboundAt !== null) ??
      this.chat(matches)
    );
  }

  async listChats(
    accountId: string,
    deviceId: string,
    options: ListChatsFilter,
  ): Promise<Chat[]> {
    const search = options.search?.toLowerCase() ?? "";
    return this.chats
      .filter(
        (chat) =>
          chat.accountId === accountId &&
          chat.deviceId === deviceId &&
          `${chat.name ?? ""} ${chat.phone ?? ""}`
            .toLowerCase()
            .includes(search),
      )
      .slice(0, options.limit)
      .map((row) => new Chat(chatPropsOf(row)));
  }

  async listInbox(
    accountId: string,
    { deviceIds, types, tab, search, chatIds, after, limit }: InboxFilter,
  ): Promise<InboxPage> {
    const term = searchFold(search ?? "");
    const tabs: Record<InboxFilter["tab"], (chat: ChatRow) => boolean> = {
      all: () => true,
      unread: (chat) => chat.unreadCount > 0,
      waiting: (chat) => Boolean(chat.waitingSince),
      posts: (chat) => Boolean(chat.hasPostMessages),
      groups: (chat) => chat.isGroup,
    };
    const found = this.chats
      .filter(
        (chat): chat is ChatRow & { lastMessageAt: Date } =>
          chat.accountId === accountId &&
          chat.lastMessageAt !== null &&
          (!deviceIds || deviceIds.includes(chat.deviceId)) &&
          (!types || types.includes(chat.type)) &&
          (!chatIds || chatIds.includes(chat.id)) &&
          tabs[tab](chat) &&
          searchFold(
            `${chat.name ?? ""} ${chat.phone ?? ""} ${chat.username ?? ""}`,
          ).includes(term),
      )
      .map((chat) => ({ sentAt: chat.lastMessageAt, id: chat.id }))
      .filter(
        (chat) => !after || isBefore(chat, { sentAt: after.at, id: after.id }),
      )
      .sort(newestFirst)
      .slice(0, limit + 1);
    const page = found.slice(0, limit);
    const last = page.at(-1);
    return {
      chats: await this.findChatPreviews(
        accountId,
        page.map(({ id }) => id),
      ),
      next:
        found.length > limit && last ? { at: last.sentAt, id: last.id } : null,
    };
  }

  async findChatPreviews(
    accountId: string,
    chatIds: string[],
  ): Promise<ChatPreview[]> {
    const rows = chatIds.flatMap(
      (id) =>
        this.chats.find(
          (chat) => chat.accountId === accountId && chat.id === id,
        ) ?? [],
    );
    return Promise.all(
      rows.map(async (row) => {
        const chat = new Chat(chatPropsOf(row));
        const state = {
          waitingSince: row.waitingSince ?? null,
          hasPostMessages: row.hasPostMessages ?? false,
        };
        const [last] = await this.listMessages(accountId, chat.deviceId, {
          chatId: chat.id,
          limit: 1,
        });
        if (!last) return new ChatPreview(chat, null, null, state);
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
        return new ChatPreview(
          chat,
          {
            id,
            senderName,
            fromMe,
            status,
            type,
            content,
            sentAt: last.sentAt,
            errorReason: error?.reason ?? null,
            deletedScope,
          },
          null,
          state,
        );
      }),
    );
  }

  async countUnreadChats(accountId: string): Promise<number> {
    return this.chats.filter(
      (chat) => chat.accountId === accountId && chat.unreadCount > 0,
    ).length;
  }

  async findMessage(
    accountId: string,
    deviceId: string,
    id: string,
  ): Promise<ChatMessage | null> {
    return (await this.findMessages(accountId, deviceId, [id]))[0] ?? null;
  }

  async deleteForMe(
    accountId: string,
    deviceId: string,
    id: string,
    now: Date,
  ): Promise<"deleted" | "already" | "missing"> {
    const row = this.messages.find(
      (message) =>
        message.accountId === accountId &&
        message.deviceId === deviceId &&
        message.id === id,
    );
    if (!row) return "missing";
    if (row.deletedAt) return "already";
    // As the database does: the content and the file go, the place stays.
    Object.assign(row, {
      content: {},
      type: "system",
      hasMedia: false,
      media: null,
      deletedAt: now,
      deletedScope: "ME",
    });
    return "deleted";
  }

  async findMessages(
    accountId: string,
    deviceId: string,
    ids: string[],
  ): Promise<ChatMessage[]> {
    return this.messages
      .filter(
        (message) =>
          message.accountId === accountId &&
          message.deviceId === deviceId &&
          ids.includes(message.id),
      )
      .map((row) => new ChatMessage(propsOf(row)));
  }

  async listMessages(
    accountId: string,
    deviceId: string,
    { chatId, before, after, limit }: ListMessagesFilter,
  ): Promise<ChatMessage[]> {
    const found = this.messages
      .filter(
        (message) =>
          message.accountId === accountId &&
          message.deviceId === deviceId &&
          (chatId === undefined || message.chatId === chatId) &&
          (!before || isBefore(message, before)) &&
          (!after ||
            (!isBefore(message, after) &&
              !(
                message.sentAt.getTime() === after.sentAt.getTime() &&
                message.id === after.id
              ))),
      )
      .sort(newestFirst);
    // After a position, the oldest of the newer ones.
    return (after ? found.slice(-limit) : found.slice(0, limit)).map(
      (row) => new ChatMessage(propsOf(row)),
    );
  }

  /** Each word as a piece of the content, folded: the database finds it at
   *  the start of a word of the text (`message_search_idx`). */
  async searchMessages(
    accountId: string,
    { deviceIds, chatId, query, before, limit }: SearchMessagesFilter,
  ): Promise<ChatMessage[]> {
    const words = query.split(" & ").map((word) => word.replace(/:\*$/, ""));
    return this.messages
      .filter(
        (row) =>
          row.accountId === accountId &&
          row.deletedAt === null &&
          (!deviceIds || deviceIds.includes(row.deviceId)) &&
          (!chatId || row.chatId === chatId) &&
          (!before || isBefore(row, before)),
      )
      .filter((row) => {
        const text = searchFold(JSON.stringify(row.content ?? {}));
        return words.every((word) => text.includes(word));
      })
      .sort(newestFirst)
      .map((row) => new ChatMessage(propsOf(row)))
      .slice(0, limit);
  }

  async clearRawInternal(): Promise<number> {
    return 0;
  }

  private chat(matches: (chat: ChatRow) => boolean): Chat | null {
    const row = this.chats.find(matches);
    return row ? new Chat(chatPropsOf(row)) : null;
  }
}
