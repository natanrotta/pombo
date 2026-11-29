import { inject, injectable } from "tsyringe";
import type {
  DeliveryStatus,
  StoredContent,
  StoredMessageType,
} from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import type {
  chat as PrismaChat,
  message as PrismaMessage,
} from "@generated/prisma/client";
import { Chat } from "@modules/conversations/domain/entity/chat.entity";
import { ChatMessage } from "@modules/conversations/domain/entity/chat-message.entity";
import {
  ChatPreview,
  type LastMessageProps,
} from "@modules/conversations/domain/entity/chat-preview.entity";
import type {
  IConversationsRepository,
  ListChatsFilter,
  ListMessagesFilter,
} from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";

/** The original message, which only the connector reads. It can be large. */
const WITHOUT_RAW = { raw_encrypted: true } as const;
/** Only the list with previews shows it. */
const WITHOUT_LAST_CONTENT = { last_message_content_encrypted: true } as const;

type ChatRow = Omit<PrismaChat, keyof typeof WITHOUT_LAST_CONTENT>;

function chatsOf(deviceIds: string[], filter: ListChatsFilter) {
  const search = filter.search?.trim();
  const digits = search?.replace(/\D/g, "");
  return {
    where: {
      device_id: { in: deviceIds },
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" as const } },
              ...(digits ? [{ phone: { contains: digits } }] : []),
            ],
          }
        : {}),
    },
    orderBy: {
      last_message_at: { sort: "desc" as const, nulls: "last" as const },
    },
    take: filter.limit,
  };
}

@injectable()
export class PrismaConversationsRepository implements IConversationsRepository {
  constructor(
    @inject(DI_TOKENS.ContentCipher)
    private readonly cipher: IContentCipher,
  ) {}

  private toChat(row: ChatRow): Chat {
    return new Chat({
      deviceId: row.device_id,
      jid: row.jid,
      phone: row.phone,
      name: row.name,
      isGroup: row.is_group,
      lastMessageAt: row.last_message_at,
      lastInboundAt: row.last_inbound_at,
    });
  }

  /** null when it cannot be decrypted any more. */
  private open(deviceId: string, sealed: string): StoredContent | null {
    const opened = this.cipher.open(deviceId, sealed);
    return opened === null ? null : (JSON.parse(opened) as StoredContent);
  }

  private toLastMessage(row: PrismaChat): LastMessageProps | null {
    // The trigger writes all of them together, or none.
    if (
      row.last_message_id === null ||
      row.last_message_type === null ||
      row.last_message_from_me === null ||
      row.last_message_content_encrypted === null ||
      row.last_message_sent_at === null
    ) {
      return null;
    }
    return {
      id: row.last_message_id,
      senderName: row.last_message_sender_name,
      fromMe: row.last_message_from_me,
      status: row.last_message_status as DeliveryStatus | null,
      type: row.last_message_type as StoredMessageType,
      content: this.open(row.device_id, row.last_message_content_encrypted),
      sentAt: row.last_message_sent_at,
    };
  }

  private toMessage(row: Omit<PrismaMessage, "raw_encrypted">): ChatMessage {
    return new ChatMessage({
      id: row.id,
      deviceId: row.device_id,
      chatJid: row.chat_jid,
      waMessageId: row.wa_message_id,
      senderName: row.sender_name,
      fromMe: row.from_me,
      // The CHECK of the table allows only these.
      status: row.status as DeliveryStatus | null,
      type: row.type as StoredMessageType,
      hasMedia: row.has_media,
      content: this.open(row.device_id, row.content_encrypted),
      sentAt: row.sent_at,
    });
  }

  async findChat(deviceId: string, jid: string): Promise<Chat | null> {
    try {
      const row = await prisma.chat.findUnique({
        omit: WITHOUT_LAST_CONTENT,
        where: { device_id_jid: { device_id: deviceId, jid } },
      });
      return row ? this.toChat(row) : null;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findChatByPhone(deviceId: string, phone: string): Promise<Chat | null> {
    try {
      const row = await prisma.chat.findFirst({
        omit: WITHOUT_LAST_CONTENT,
        where: { device_id: deviceId, phone, is_group: false },
        // Two rows for one phone are possible only until the connector merges
        // them. The one where the person wrote is the one that counts.
        orderBy: { last_inbound_at: { sort: "desc", nulls: "last" } },
      });
      return row ? this.toChat(row) : null;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async listChats(deviceId: string, filter: ListChatsFilter): Promise<Chat[]> {
    try {
      const rows = await prisma.chat.findMany({
        ...chatsOf([deviceId], filter),
        omit: WITHOUT_LAST_CONTENT,
      });
      return rows.map((row) => this.toChat(row));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async listChatPreviews(
    deviceIds: string[],
    filter: ListChatsFilter,
  ): Promise<ChatPreview[]> {
    try {
      const rows = await prisma.chat.findMany(chatsOf(deviceIds, filter));
      return rows.map(
        (row) => new ChatPreview(this.toChat(row), this.toLastMessage(row)),
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findMessage(deviceId: string, id: string): Promise<ChatMessage | null> {
    const [message] = await this.findMessages(deviceId, [id]);
    return message ?? null;
  }

  async findMessages(deviceId: string, ids: string[]): Promise<ChatMessage[]> {
    if (ids.length === 0) return [];
    try {
      const rows = await prisma.message.findMany({
        omit: WITHOUT_RAW,
        where: { device_id: deviceId, id: { in: ids } },
      });
      return rows.map((row) => this.toMessage(row));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async listMessages(
    deviceId: string,
    { chatJid, before, limit }: ListMessagesFilter,
  ): Promise<ChatMessage[]> {
    try {
      const rows = await prisma.message.findMany({
        omit: WITHOUT_RAW,
        where: {
          device_id: deviceId,
          ...(chatJid === undefined ? {} : { chat_jid: chatJid }),
          ...(before
            ? {
                // The OR alone cannot use the index: each older page would
                // read again everything newer than it.
                sent_at: { lte: before.sentAt },
                OR: [
                  { sent_at: { lt: before.sentAt } },
                  { sent_at: before.sentAt, id: { lt: before.id } },
                ],
              }
            : {}),
        },
        orderBy: [{ sent_at: "desc" }, { id: "desc" }],
        take: limit,
      });
      return rows.map((row) => this.toMessage(row));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async purgeMessages(before: Date): Promise<number> {
    try {
      // The connector locks a chat and then its messages. Deleting the newest
      // message locks them in the other order (by the trigger), so both could
      // wait for each other, and a save that fails makes the connector
      // reconnect. So this never waits: it takes first the chats whose newest
      // message expired, and whatever is busy stays for the next run.
      return await prisma.$executeRaw`
        WITH idle AS MATERIALIZED (
          SELECT c.device_id, c.jid
          FROM chat c
          JOIN message newest ON newest.id = c.last_message_id
          WHERE newest.created_at < ${before}
          FOR UPDATE OF c SKIP LOCKED
        ),
        expired AS MATERIALIZED (
          SELECT m.id
          FROM message m
          WHERE m.created_at < ${before}
            AND NOT EXISTS (
              SELECT 1 FROM chat c
              WHERE c.device_id = m.device_id
                AND c.jid = m.chat_jid
                AND c.last_message_id = m.id
                AND (c.device_id, c.jid) NOT IN (
                  SELECT device_id, jid FROM idle
                )
            )
          FOR UPDATE OF m SKIP LOCKED
        )
        DELETE FROM message USING expired WHERE message.id = expired.id`;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }
}
