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
import type {
  IConversationsRepository,
  ListMessagesFilter,
} from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";

/** The original message, which only the connector reads. It can be large. */
const WITHOUT_RAW = { raw_encrypted: true } as const;

@injectable()
export class PrismaConversationsRepository implements IConversationsRepository {
  constructor(
    @inject(DI_TOKENS.ContentCipher)
    private readonly cipher: IContentCipher,
  ) {}

  private toChat(row: PrismaChat): Chat {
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

  private toMessage(row: Omit<PrismaMessage, "raw_encrypted">): ChatMessage {
    const opened = this.cipher.open(row.device_id, row.content_encrypted);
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
      content: opened === null ? null : (JSON.parse(opened) as StoredContent),
      sentAt: row.sent_at,
    });
  }

  async findChat(deviceId: string, jid: string): Promise<Chat | null> {
    try {
      const row = await prisma.chat.findUnique({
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

  async listChats(
    deviceId: string,
    options: { search?: string | undefined; limit: number },
  ): Promise<Chat[]> {
    const search = options.search?.trim();
    const digits = search?.replace(/\D/g, "");
    try {
      const rows = await prisma.chat.findMany({
        where: {
          device_id: deviceId,
          ...(search
            ? {
                OR: [
                  { name: { contains: search, mode: "insensitive" as const } },
                  ...(digits ? [{ phone: { contains: digits } }] : []),
                ],
              }
            : {}),
        },
        orderBy: { last_message_at: { sort: "desc", nulls: "last" } },
        take: options.limit,
      });
      return rows.map((row) => this.toChat(row));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findLastMessages(
    deviceId: string,
    chatJids: string[],
  ): Promise<ChatMessage[]> {
    if (chatJids.length === 0) return [];
    try {
      // One index lookup per chat. Prisma's `distinct` would load every message.
      const rows = await prisma.$queryRaw<{ id: string }[]>`
        SELECT last.id
        FROM unnest(${chatJids}::text[]) AS chat(jid)
        CROSS JOIN LATERAL (
          SELECT id FROM message
          WHERE device_id = ${deviceId} AND chat_jid = chat.jid
          ORDER BY sent_at DESC, id DESC
          LIMIT 1
        ) AS last`;
      return await this.findMessages(
        deviceId,
        rows.map(({ id }) => id),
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
      const { count } = await prisma.message.deleteMany({
        where: { created_at: { lt: before } },
      });
      return count;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }
}
