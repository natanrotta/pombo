import { injectable } from "tsyringe";
import {
  MESSAGE_ERROR_REASONS,
  type MessageDeletedScope,
  type MessageErrorDTO,
  type MessageStatus,
  metaErrorReason,
  metaErrorRule,
  type StoredContent,
  type StoredMessageType,
} from "@pingo/shared-types";
import { deleteInBatches } from "@core/database/delete-in-batches";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import type {
  chat as PrismaChat,
  message as PrismaMessage,
} from "@generated/prisma/client";
import { Chat } from "@modules/conversations/domain/entity/chat.entity";
import {
  ChatMessage,
  type MessageReaction,
} from "@modules/conversations/domain/entity/chat-message.entity";
import {
  ChatPreview,
  type LastMessageProps,
} from "@modules/conversations/domain/entity/chat-preview.entity";
import type {
  IConversationsRepository,
  ListChatsFilter,
  ListMessagesFilter,
} from "@modules/conversations/domain/repository/conversations-repository.interface";
import { parseJson } from "@shared/util/parse-json";

/** The original message, which only who received it reads. It can be large. */
const WITHOUT_RAW = { raw: true } as const;
/** Only the list with previews shows it. */
const WITHOUT_LAST = { last_message: true } as const;
const WITH_JID = { chat: { select: { jid: true } } } as const;

type ChatRow = Omit<PrismaChat, keyof typeof WITHOUT_LAST>;
type MessageRow = Omit<PrismaMessage, "raw"> & {
  chat: { jid: string | null };
};

/** `chat.last_message`, as the trigger `message_sync_chat` writes it. */
interface StoredLastMessage {
  id: string;
  type: "INBOUND" | "OUTBOUND";
  contentType: StoredMessageType;
  senderName: string | null;
  status: MessageStatus | null;
  content: string;
  occurredAt: string;
  errorCode: number | null;
  errorReason: string | null;
  /** Absent in a copy made before messages said for whom they were deleted. */
  deletedScope?: "EVERYONE" | "ME" | null;
}

const deletedScopeOf = (
  scope: "EVERYONE" | "ME" | null | undefined,
): MessageDeletedScope | null =>
  scope === "EVERYONE" ? "everyone" : scope === "ME" ? "me" : null;

/** Little enough to delete in a moment: a long delete holds back who writes. */
const PURGE_BATCH = 2000;

const reactionKey = (chatId: string, waMessageId: string): string =>
  `${chatId}\u0000${waMessageId}`;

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
              {
                username: {
                  contains: search.replace(/^@/, ""),
                  mode: "insensitive" as const,
                },
              },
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
  private toChat(row: ChatRow): Chat {
    return new Chat({
      id: row.id,
      type: row.type,
      deviceId: row.device_id,
      jid: row.jid,
      phone: row.phone,
      name: row.name,
      username: row.username,
      igsid: row.igsid,
      isGroup: row.is_group,
      lastMessageAt: row.last_message_at,
      lastInboundAt: row.last_inbound_at,
      unreadCount: row.unread_count,
      windowClosesAt: row.close_window_at,
    });
  }

  private toLastMessage(row: PrismaChat): LastMessageProps | null {
    const last = row.last_message as StoredLastMessage | null;
    return (
      last && {
        id: last.id,
        senderName: last.senderName,
        fromMe: last.type === "OUTBOUND",
        status: last.status,
        type: last.contentType,
        content: parseJson<StoredContent>(last.content),
        sentAt: new Date(last.occurredAt),
        errorReason: last.errorReason,
        deletedScope: deletedScopeOf(last.deletedScope),
      }
    );
  }

  private toError(row: MessageRow): MessageErrorDTO | null {
    const { error_code: code, error_reason } = row;
    if (code === null && error_reason === null) return null;
    const reason = MESSAGE_ERROR_REASONS.find(
      (known) => known === error_reason,
    );
    return {
      reason: reason ?? metaErrorReason(code),
      code,
      details: row.error_details,
      action:
        reason === "expired" || reason === "unreadable"
          ? null
          : (metaErrorRule(reason ?? metaErrorReason(code)).action ?? null),
    };
  }

  private toMessage(
    row: MessageRow,
    reactions: Map<string, MessageReaction[]>,
  ): ChatMessage {
    return new ChatMessage({
      id: row.id,
      deviceId: row.device_id,
      chatId: row.chat_id,
      chatJid: row.chat.jid,
      waMessageId: row.wa_message_id,
      senderName: row.sender_name,
      fromMe: row.type === "OUTBOUND",
      // The CHECK of the table refuses the one that is missing here.
      status: row.status as MessageStatus | null,
      type: row.content_type,
      hasMedia: row.has_media,
      content: parseJson<StoredContent>(row.content),
      source: row.source,
      sentAt: row.occurred_at,
      deliveredAt: row.delivered_at,
      readAt: row.read_at,
      playedAt: row.played_at,
      failedAt: row.failed_at,
      error: this.toError(row),
      editedAt: row.edited_at,
      deletedAt: row.deleted_at,
      deletedScope: deletedScopeOf(row.deleted_scope),
      reactions:
        (row.wa_message_id !== null &&
          reactions.get(reactionKey(row.chat_id, row.wa_message_id))) ||
        [],
    });
  }

  /** The messages with their reactions, read for the whole page at once. A
   *  reaction points to the provider's id of its message, and not to our row:
   *  it can come before the message. */
  private async toMessages(rows: MessageRow[]): Promise<ChatMessage[]> {
    const targets = rows.flatMap((row) =>
      row.wa_message_id === null ? [] : [row.wa_message_id],
    );
    const found =
      targets.length === 0
        ? []
        : await prisma.message_reaction.findMany({
            where: {
              chat_id: { in: [...new Set(rows.map((row) => row.chat_id))] },
              target_wa_message_id: { in: targets },
              // A removed one is a tombstone that only keeps the order.
              emoji: { not: "" },
            },
            orderBy: [{ occurred_at: "asc" }, { id: "asc" }],
          });
    const reactions = new Map<string, MessageReaction[]>();
    for (const reaction of found) {
      const key = reactionKey(reaction.chat_id, reaction.target_wa_message_id);
      const list = reactions.get(key) ?? [];
      list.push({
        emoji: reaction.emoji,
        fromMe: reaction.from_me,
        senderName: reaction.sender_name,
        reactedAt: reaction.occurred_at,
      });
      reactions.set(key, list);
    }
    return rows.map((row) => this.toMessage(row, reactions));
  }

  async findChat(deviceId: string, jid: string): Promise<Chat | null> {
    try {
      const row = await prisma.chat.findUnique({
        omit: WITHOUT_LAST,
        where: { device_id_jid: { device_id: deviceId, jid } },
      });
      return row ? this.toChat(row) : null;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findChatById(deviceId: string, id: string): Promise<Chat | null> {
    return (await this.findChatsById(deviceId, [id]))[0] ?? null;
  }

  async findChatsById(deviceId: string, ids: string[]): Promise<Chat[]> {
    if (ids.length === 0) return [];
    try {
      const rows = await prisma.chat.findMany({
        omit: WITHOUT_LAST,
        where: { device_id: deviceId, id: { in: ids } },
      });
      return rows.map((row) => this.toChat(row));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findChatByPhone(deviceId: string, phone: string): Promise<Chat | null> {
    try {
      const row = await prisma.chat.findFirst({
        omit: WITHOUT_LAST,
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
        omit: WITHOUT_LAST,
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
        include: WITH_JID,
        where: { device_id: deviceId, id: { in: ids } },
      });
      return await this.toMessages(rows);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async listMessages(
    deviceId: string,
    { chatId, before, limit }: ListMessagesFilter,
  ): Promise<ChatMessage[]> {
    try {
      const rows = await prisma.message.findMany({
        omit: WITHOUT_RAW,
        include: WITH_JID,
        where: {
          device_id: deviceId,
          ...(chatId === undefined ? {} : { chat_id: chatId }),
          ...(before
            ? {
                // The OR alone cannot use the index: each older page would
                // read again everything newer than it.
                occurred_at: { lte: before.sentAt },
                OR: [
                  { occurred_at: { lt: before.sentAt } },
                  { occurred_at: before.sentAt, id: { lt: before.id } },
                ],
              }
            : {}),
        },
        orderBy: [{ occurred_at: "desc" }, { id: "desc" }],
        take: limit,
      });
      return await this.toMessages(rows);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async purgeMessages(before: Date): Promise<number> {
    let total = 0;
    for (;;) {
      const deleted = await this.purgeBatch(before);
      // A smaller batch is not the last one: part of it can be in use.
      if (deleted === 0) break;
      total += deleted;
    }
    await this.purgeReactions(before);
    return total;
  }

  /** A reaction (or the tombstone of a removed one) that did not change since
   *  then: its message is gone too, or goes in the next run. Nothing else locks these rows, and no trigger reads
   *  them. */
  private async purgeReactions(before: Date): Promise<void> {
    try {
      await deleteInBatches((limit) =>
        prisma.message_reaction.deleteMany({
          where: { updated_at: { lt: before } },
          limit,
        }),
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  private async purgeBatch(before: Date): Promise<number> {
    try {
      // Whoever saves a message locks its chat and then the message. Deleting
      // locks them in the other order (by the trigger), so both could wait for
      // each other, and a save that fails makes the connector reconnect. So this
      // never waits: it takes first the chats that the trigger will change, and
      // whatever is busy stays for the next run.
      return await prisma.$executeRaw`
        WITH old AS MATERIALIZED (
          SELECT id, chat_id FROM message
          WHERE created_at < ${before}
          ORDER BY created_at
          LIMIT ${PURGE_BATCH}
        ),
        idle AS MATERIALIZED (
          SELECT c.id FROM chat c
          WHERE c.id IN (SELECT chat_id FROM old)
          FOR UPDATE OF c SKIP LOCKED
        ),
        expired AS MATERIALIZED (
          SELECT m.id FROM message m
          WHERE m.id IN (SELECT id FROM old)
            AND m.chat_id IN (SELECT id FROM idle)
          FOR UPDATE OF m SKIP LOCKED
        )
        DELETE FROM message USING expired WHERE message.id = expired.id`;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }
}
