import { injectable } from "tsyringe";
import {
  type DeviceType,
  type MediaStatus,
  type MessageDeletedScope,
  type MessageStatus,
  type StoredContent,
  type StoredMessageType,
} from "@pingo/shared-types";
import { appendDeviceEvent } from "@core/database/append-device-event";
import { prisma } from "@core/database/prisma/prisma-client";
import {
  carrierStatus,
  NOT_A_CARRIER,
  notACarrier,
  REACTION_CARRIER_TYPE,
  shownType,
} from "@core/database/reaction-carrier";
import { reactionEmojiOf } from "@core/database/save-message-reaction";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { Prisma } from "@generated/prisma/client";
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
  InboxFilter,
  InboxPage,
  ListChatsFilter,
  ListMessagesFilter,
  SearchMessagesFilter,
} from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { ReadReceiptTarget } from "@modules/conversations/domain/provider/channel.interface";
import { readMessageError } from "@modules/conversations/domain/value-object/message-error";
import { containsPattern } from "@modules/conversations/domain/value-object/search-terms";
import { parseJson } from "@shared/util/parse-json";

/** The original message, which only who received it reads, and what a send
 *  sends. They can be large. */
const WITHOUT_RAW = { raw: true, outgoing: true } as const;
/** Only the list with previews shows it. */
const WITHOUT_LAST = { last_message: true } as const;
const WITH_JID = {
  chat: { select: { jid: true } },
} as const;

type ChatRow = Omit<PrismaChat, keyof typeof WITHOUT_LAST>;
type MessageRow = Omit<PrismaMessage, keyof typeof WITHOUT_RAW> & {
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

/** Each tab is a literal predicate, so the planner can use its partial index
 *  (`chat_unread_idx`, `chat_waiting_idx`, `chat_groups_idx`, each also
 *  without the deleted chats); a parameter would hide it. */
const TAB_FILTER: Record<InboxFilter["tab"], Prisma.Sql> = {
  all: Prisma.empty,
  unread: Prisma.sql`AND c.unread_count > 0`,
  waiting: Prisma.sql`AND c.waiting_since IS NOT NULL`,
  groups: Prisma.sql`AND c.is_group`,
};

/** Rows read by id come back in no order: this puts them in the given one. */
const PHONE_LIKE = /^[\d\s+().-]+$/;

/** A search the client wrote can be made slow (a common word, a short piece
 *  of a name): it gives up instead of holding a connection. */
const bounded = <T>(
  query: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> =>
  prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL statement_timeout = '4s'`;
    return query(tx);
  });

const inOrderOf = <T extends { id: string }>(ids: string[], rows: T[]): T[] => {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => byId.get(id) ?? []);
};

/** Little enough to change in a moment: a long update holds back who writes. */
const RAW_BATCH = 2000;

const reactionKey = (chatId: string, waMessageId: string): string =>
  `${chatId}\u0000${waMessageId}`;

function chatsOf(
  accountId: string,
  deviceIds: string[],
  filter: ListChatsFilter,
) {
  const search = filter.search?.trim();
  const digits = search?.replace(/\D/g, "");
  return {
    where: {
      account_id: accountId,
      device_id: { in: deviceIds },
      deleted_at: null,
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
      type: shownType(row.content_type),
      hasMedia: row.has_media,
      content: parseJson<StoredContent>(row.content),
      source: row.source,
      sentAt: row.occurred_at,
      deliveredAt: row.delivered_at,
      readAt: row.read_at,
      playedAt: row.played_at,
      failedAt: row.failed_at,
      error: readMessageError(row),
      editedAt: row.edited_at,
      deletedAt: row.deleted_at,
      deletedScope: deletedScopeOf(row.deleted_scope),
      reactions:
        (row.wa_message_id !== null &&
          reactions.get(reactionKey(row.chat_id, row.wa_message_id))) ||
        [],
      // The file of a deleted message is gone, or about to be.
      media: row.media_status && {
        id: row.id,
        status: (row.deleted_at
          ? "unavailable"
          : row.media_status.toLowerCase()) as MediaStatus,
      },
    });
  }

  /**
   * The messages with their reactions, read for the whole page at once. A
   * reaction is a `reaction` row that names the provider's id of its message,
   * and not our row: it can come before the message. What a message shows is
   * the newest row of each person (ours, the member of a group, or the person
   * of the chat), unless that one removed it; one that Pingo sends counts
   * once the channel took it. As `shownReaction`
   * (`core/database/save-message-reaction`) and the connector decide.
   */
  private async toMessages(rows: MessageRow[]): Promise<ChatMessage[]> {
    const targets = rows.flatMap((row) =>
      row.wa_message_id === null ? [] : [row.wa_message_id],
    );
    const found =
      targets.length === 0
        ? []
        : await prisma.message.findMany({
            where: {
              chat_id: { in: [...new Set(rows.map((row) => row.chat_id))] },
              content_type: REACTION_CARRIER_TYPE,
              target_wa_message_id: { in: targets },
              OR: [
                { status: null },
                {
                  status: {
                    notIn: ["PENDING", "SENDING", "FAILED", "UNCERTAIN"],
                  },
                },
              ],
            },
            select: {
              chat_id: true,
              target_wa_message_id: true,
              type: true,
              sender_jid: true,
              sender_name: true,
              content: true,
              occurred_at: true,
              chat: { select: { is_group: true } },
            },
            orderBy: [
              { occurred_at: "asc" },
              { created_at: "asc" },
              { id: "asc" },
            ],
          });
    // The newest of each person replaces the older ones.
    const newest = new Map<string, Map<string, MessageReaction>>();
    for (const reaction of found) {
      const key = reactionKey(
        reaction.chat_id,
        reaction.target_wa_message_id ?? "",
      );
      const reactor =
        reaction.type === "OUTBOUND"
          ? "me"
          : reaction.chat.is_group
            ? `jid:${reaction.sender_jid ?? ""}`
            : "them";
      const ofMessage = newest.get(key) ?? new Map<string, MessageReaction>();
      // Deleted first, so that it takes the place of the newest in the order.
      ofMessage.delete(reactor);
      ofMessage.set(reactor, {
        emoji: reactionEmojiOf(reaction.content),
        fromMe: reaction.type === "OUTBOUND",
        senderName: reaction.sender_name,
        reactedAt: reaction.occurred_at,
      });
      newest.set(key, ofMessage);
    }
    const reactions = new Map<string, MessageReaction[]>();
    for (const [key, ofMessage] of newest) {
      reactions.set(
        key,
        // One without an emoji removed the reaction.
        [...ofMessage.values()].filter(({ emoji }) => emoji !== ""),
      );
    }
    return rows.map((row) => this.toMessage(row, reactions));
  }

  async findChat(
    accountId: string,
    deviceId: string,
    jid: string,
  ): Promise<Chat | null> {
    try {
      const row = await prisma.chat.findFirst({
        omit: WITHOUT_LAST,
        where: { account_id: accountId, device_id: deviceId, jid },
      });
      return row ? this.toChat(row) : null;
    } catch (error) {
      throw mapPrismaError(error);
    }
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
    if (ids.length === 0) return [];
    try {
      const rows = await prisma.chat.findMany({
        omit: WITHOUT_LAST,
        where: { account_id: accountId, device_id: deviceId, id: { in: ids } },
      });
      return rows.map((row) => this.toChat(row));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findChatByPhone(
    accountId: string,
    deviceId: string,
    phone: string,
  ): Promise<Chat | null> {
    try {
      const row = await prisma.chat.findFirst({
        omit: WITHOUT_LAST,
        where: {
          account_id: accountId,
          device_id: deviceId,
          phone,
          is_group: false,
        },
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
    accountId: string,
    deviceId: string,
    filter: ListChatsFilter,
  ): Promise<Chat[]> {
    try {
      const rows = await prisma.chat.findMany({
        ...chatsOf(accountId, [deviceId], filter),
        omit: WITHOUT_LAST,
      });
      return rows.map((row) => this.toChat(row));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async listInbox(
    accountId: string,
    {
      deviceIds,
      types,
      tab,
      search,
      from,
      to,
      chatIds,
      after,
      limit,
    }: InboxFilter,
  ): Promise<InboxPage> {
    try {
      const term = search?.trim();
      // A number typed with its punctuation ("+55 (11) 9888") is also looked
      // for by its digits; a name with a number in it ("Apto 12") is not, or
      // every phone with a 12 would come.
      const digits =
        term && PHONE_LIKE.test(term) ? term.replace(/\D/g, "") : "";
      // The trigrams of `chat_search_idx`: the same expression, the same fold.
      const matches = term
        ? Prisma.sql`AND (chat_search_text(c.name, c.phone, c.username)
              LIKE ${containsPattern(term.replace(/^@/, ""))}
            ${
              digits && digits !== term
                ? Prisma.sql`OR chat_search_text(c.name, c.phone, c.username)
                    LIKE ${containsPattern(digits)}`
                : Prisma.empty
            })`
        : Prisma.empty;
      // One more row tells whether there is another page.
      const rows = await bounded(
        (tx) => tx.$queryRaw<{ id: string; last_message_at: Date | null }[]>`
        SELECT c.id, c.last_message_at FROM chat c
        WHERE c.account_id = ${accountId}
          ${
            // A chat with no message ("Nova conversa") is in no list until its
            // first one; read by its id, the dashboard opens it.
            chatIds
              ? Prisma.empty
              : Prisma.sql`AND c.last_message_at IS NOT NULL`
          }
          AND c.deleted_at IS NULL
          ${deviceIds ? Prisma.sql`AND c.device_id = ANY(${deviceIds}::text[])` : Prisma.empty}
          ${types ? Prisma.sql`AND c.type::text = ANY(${types}::text[])` : Prisma.empty}
          ${chatIds ? Prisma.sql`AND c.id = ANY(${chatIds}::text[])` : Prisma.empty}
          ${TAB_FILTER[tab]}
          ${from ? Prisma.sql`AND c.last_message_at >= ${from}` : Prisma.empty}
          ${to ? Prisma.sql`AND c.last_message_at <= ${to}` : Prisma.empty}
          ${matches}
          ${
            after
              ? Prisma.sql`AND (c.last_message_at, c.id) < (${after.at}, ${after.id})`
              : Prisma.empty
          }
        ORDER BY c.last_message_at DESC, c.id DESC
        LIMIT ${limit + 1}`,
      );
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      return {
        chats: await this.findChatPreviews(
          accountId,
          page.map(({ id }) => id),
        ),
        next:
          rows.length > limit && last?.last_message_at
            ? { at: last.last_message_at, id: last.id }
            : null,
      };
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findChatPreviews(
    accountId: string,
    chatIds: string[],
  ): Promise<ChatPreview[]> {
    if (chatIds.length === 0) return [];
    try {
      const rows = await prisma.chat.findMany({
        where: { account_id: accountId, id: { in: chatIds }, deleted_at: null },
      });
      return inOrderOf(chatIds, rows).map(
        (row) =>
          new ChatPreview(
            this.toChat(row),
            this.toLastMessage(row),
            row.avatar_key,
            {
              waitingSince: row.waiting_since,
              hasPostMessages: row.has_post_messages,
            },
          ),
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async countUnreadChats(accountId: string): Promise<number> {
    try {
      const [row] = await prisma.$queryRaw<[{ count: number }]>`
        SELECT count(*)::int AS count FROM chat
        WHERE account_id = ${accountId} AND unread_count > 0
          AND deleted_at IS NULL`;
      return row.count;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async deleteChat(
    accountId: string,
    chatId: string,
    now: Date,
  ): Promise<boolean> {
    try {
      return await prisma.$transaction(async (tx) => {
        // The chat first: a message's save takes it too (`message_sync_chat`),
        // so one that lands meanwhile is either seen here or waits for us.
        const [chat] = await tx.$queryRaw<{ has_newer: boolean }[]>`
          SELECT COALESCE(last_message_at > ${now}::timestamp, false) AS has_newer
          FROM chat WHERE id = ${chatId} AND account_id = ${accountId}
          FOR UPDATE`;
        if (!chat) return false;
        // A message newer than the request wins: the chat stays.
        if (chat.has_newer) return true;
        // The trigger `chat_live` tells the dashboard, once it is deleted.
        await tx.$executeRaw`
          UPDATE chat SET
            deleted_at = COALESCE(deleted_at, ${now}::timestamp),
            waiting_since = NULL
          WHERE id = ${chatId}`;
        // Back with a new message, it has no old badge nor wait. Read only in
        // Pingo: no receipt goes to the person (`readReceiptTargetInternal`
        // reads the rows of one mark, by its time).
        await tx.message.updateMany({
          where: {
            chat_id: chatId,
            type: "INBOUND",
            read_at: null,
            ...NOT_A_CARRIER,
          },
          data: { read_at: now },
        });
        return true;
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findMessage(
    accountId: string,
    deviceId: string,
    id: string,
  ): Promise<ChatMessage | null> {
    const [message] = await this.findMessages(accountId, deviceId, [id]);
    return message ?? null;
  }

  async findMessages(
    accountId: string,
    deviceId: string,
    ids: string[],
  ): Promise<ChatMessage[]> {
    if (ids.length === 0) return [];
    try {
      const rows = await prisma.message.findMany({
        omit: WITHOUT_RAW,
        include: WITH_JID,
        where: {
          account_id: accountId,
          device_id: deviceId,
          id: { in: ids },
          ...NOT_A_CARRIER,
        },
      });
      return await this.toMessages(rows);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async listMessages(
    accountId: string,
    deviceId: string,
    { chatId, before, after, limit }: ListMessagesFilter,
  ): Promise<ChatMessage[]> {
    try {
      const rows = await prisma.message.findMany({
        omit: WITHOUT_RAW,
        include: WITH_JID,
        where: {
          account_id: accountId,
          device_id: deviceId,
          ...NOT_A_CARRIER,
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
            : after
              ? {
                  occurred_at: { gte: after.sentAt },
                  OR: [
                    { occurred_at: { gt: after.sentAt } },
                    { occurred_at: after.sentAt, id: { gt: after.id } },
                  ],
                }
              : {}),
        },
        // After a position, the oldest of the newer ones come first.
        orderBy: after
          ? [{ occurred_at: "asc" }, { id: "asc" }]
          : [{ occurred_at: "desc" }, { id: "desc" }],
        take: limit,
      });
      if (after) rows.reverse();
      return await this.toMessages(rows);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async deleteForMe(
    accountId: string,
    deviceId: string,
    id: string,
    now: Date,
  ): Promise<"deleted" | "already" | "missing"> {
    try {
      const deleted = await prisma.$executeRaw`
        UPDATE message SET
          content = '{}', content_type = 'system', has_media = false,
          media_mime_type = NULL, media_size = NULL, raw = NULL,
          deleted_at = ${now}, deleted_scope = 'ME'
        WHERE id = ${id} AND account_id = ${accountId}
          AND device_id = ${deviceId} AND deleted_at IS NULL
          -- It would become a message of the chat.
          AND ${notACarrier("message")}`;
      if (deleted > 0) return "deleted";
      const found = await prisma.message.count({
        where: {
          id,
          account_id: accountId,
          device_id: deviceId,
          ...NOT_A_CARRIER,
        },
      });
      return found > 0 ? "already" : "missing";
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async markChatRead(
    accountId: string,
    deviceId: string,
    chatId: string,
    now: Date,
  ): Promise<number> {
    try {
      return await prisma.$transaction(async (tx) => {
        // The trigger changes the chat for each message: first the chat, in
        // the order the connector's saves take them.
        await tx.$executeRaw`SELECT 1 FROM chat
          WHERE id = ${chatId} AND account_id = ${accountId}
            AND device_id = ${deviceId}
          FOR UPDATE`;
        const { count } = await tx.message.updateMany({
          where: {
            account_id: accountId,
            device_id: deviceId,
            chat_id: chatId,
            type: "INBOUND",
            read_at: null,
            // A reaction is nothing to read.
            ...NOT_A_CARRIER,
          },
          data: { read_at: now },
        });
        return count;
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async searchMessages(
    accountId: string,
    { deviceIds, chatId, query, before, limit }: SearchMessagesFilter,
  ): Promise<ChatMessage[]> {
    try {
      // The same expression as `message_search_idx`, so it is the one read.
      const found = await bounded(
        (tx) => tx.$queryRaw<{ id: string }[]>`
        SELECT m.id FROM message m
        WHERE m.account_id = ${accountId}
          AND to_tsvector('simple', message_search_text(m.content))
            @@ to_tsquery('simple', ${query})
          AND m.deleted_at IS NULL
          AND ${notACarrier("m")}
          -- Nor the messages of a deleted chat: it left the inbox.
          AND NOT EXISTS (
            SELECT 1 FROM chat c
            WHERE c.id = m.chat_id AND c.deleted_at IS NOT NULL)
          ${deviceIds ? Prisma.sql`AND m.device_id = ANY(${deviceIds}::text[])` : Prisma.empty}
          ${chatId ? Prisma.sql`AND m.chat_id = ${chatId}` : Prisma.empty}
          ${
            before
              ? Prisma.sql`AND (m.occurred_at, m.id) < (${before.sentAt}, ${before.id})`
              : Prisma.empty
          }
        ORDER BY m.occurred_at DESC, m.id DESC
        LIMIT ${limit}`,
      );
      const ids = found.map(({ id }) => id);
      if (ids.length === 0) return [];
      const rows = await prisma.message.findMany({
        omit: WITHOUT_RAW,
        include: WITH_JID,
        where: { account_id: accountId, id: { in: ids }, ...NOT_A_CARRIER },
      });
      return await this.toMessages(inOrderOf(ids, rows));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async clearRawInternal(before: Date): Promise<number> {
    try {
      let total = 0;
      for (;;) {
        // Only the message is locked, never its chat, and never one in use.
        const cleared = await prisma.$executeRaw`
          UPDATE message SET raw = NULL
          WHERE id IN (
            SELECT m.id FROM message m
            WHERE m.raw IS NOT NULL
              AND m.created_at < ${before}
              -- A file too large to store is read live, from what raw says.
              AND (NOT m.has_media
                OR m.media_status IN ('STORED', 'UNAVAILABLE')
                OR (m.media_status = 'NOT_STORED' AND m.content_type = 'mention'))
            LIMIT ${RAW_BATCH}
            FOR UPDATE OF m SKIP LOCKED)`;
        total += cleared;
        if (cleared < RAW_BATCH) break;
      }
      for (;;) {
        // What a send sent, once nothing can send it any more. From then on
        // it cannot be sent again either.
        const cleared = await prisma.$executeRaw`
          UPDATE message SET outgoing = NULL
          WHERE id IN (
            SELECT m.id FROM message m
            WHERE m.outgoing IS NOT NULL
              AND m.created_at < ${before}
              AND m.status NOT IN ('PENDING', 'SENDING', 'UNCERTAIN')
            LIMIT ${RAW_BATCH}
            FOR UPDATE OF m SKIP LOCKED)`;
        total += cleared;
        if (cleared < RAW_BATCH) return total;
      }
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async failInterruptedSendsInternal(before: Date, now: Date): Promise<number> {
    try {
      // The unofficial devices' sends belong to the connector, which settles
      // its own.
      const stuck = await prisma.$queryRaw<{ id: string; chat_id: string }[]>`
        SELECT m.id, m.chat_id FROM message m
        WHERE m.status = 'PENDING'
          AND m.type = 'OUTBOUND'
          AND m.created_at < ${before}
          AND m.device_id NOT IN (SELECT device_id FROM device_whatsapp)
        ORDER BY m.created_at
        LIMIT ${RAW_BATCH}`;
      let failed = 0;
      for (const { id, chat_id: chatId } of stuck) {
        failed += await prisma.$transaction(async (tx) => {
          // The chat first, as every writer of its messages does.
          await tx.$executeRaw`SELECT 1 FROM chat WHERE id = ${chatId} FOR UPDATE`;
          const [row] = await tx.message.updateManyAndReturn({
            where: { id, status: "PENDING" },
            data: {
              status: "FAILED",
              failed_at: now,
              error_reason: "interrupted",
            },
            select: { device_id: true, content_type: true },
          });
          if (!row) return 0;
          await appendDeviceEvent(tx, row.device_id, "message.status", {
            outboxId: id,
            status: "FAILED",
            reason: "interrupted",
            error: {
              reason: "interrupted",
              code: null,
              details: null,
              action: null,
            },
            ...carrierStatus(row.content_type),
          });
          return 1;
        });
      }
      return failed;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async readReceiptTargetInternal(
    chatId: string,
    readAt: Date,
    limit: number,
  ): Promise<(ReadReceiptTarget & { deviceType: DeviceType }) | null> {
    try {
      const chat = await prisma.chat.findUnique({
        where: { id: chatId },
        select: {
          account_id: true,
          device_id: true,
          type: true,
          jid: true,
          igsid: true,
          close_window_at: true,
        },
      });
      if (!chat) return null;
      const read = await prisma.message.findMany({
        where: {
          chat_id: chatId,
          device_id: chat.device_id,
          type: "INBOUND",
          // The rows of this mark only: one read by another path (a later
          // mark, a delete) owes no receipt from this job.
          read_at: readAt,
          wa_message_id: { not: null },
          deleted_at: null,
        },
        orderBy: [{ occurred_at: "desc" }, { id: "desc" }],
        take: limit,
        select: { wa_message_id: true, sender_jid: true },
      });
      if (read.length === 0) return null;
      return {
        accountId: chat.account_id,
        deviceId: chat.device_id,
        deviceType: chat.type,
        chatId,
        jid: chat.jid,
        igsid: chat.igsid,
        windowClosesAt: chat.close_window_at,
        messages: read.map((row) => ({
          waMessageId: row.wa_message_id!,
          senderJid: row.sender_jid,
        })),
      };
    } catch (error) {
      throw mapPrismaError(error);
    }
  }
}
