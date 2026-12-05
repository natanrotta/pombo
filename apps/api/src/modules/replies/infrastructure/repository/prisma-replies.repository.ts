import { injectable } from "tsyringe";
import type { DeviceType } from "@pingo/shared-types";
import { appendDeviceEvent } from "@core/database/append-device-event";
import { prisma } from "@core/database/prisma/prisma-client";
import { notACarrier } from "@core/database/reaction-carrier";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { Prisma, type chat as PrismaChat } from "@generated/prisma/client";
import { Chat } from "@modules/conversations/domain/entity/chat.entity";
import type {
  IRepliesRepository,
  ListWaitingFilter,
  UnannouncedSummary,
  WaitingChat,
  WaitingChatsPage,
  WaitingWindow,
} from "@modules/replies/domain/repository/replies-repository.interface";

type WaitingRow = Pick<
  PrismaChat,
  | "id"
  | "type"
  | "device_id"
  | "jid"
  | "phone"
  | "name"
  | "username"
  | "is_group"
  | "last_message_at"
  | "last_inbound_at"
  | "unread_count"
  | "close_window_at"
> & {
  waiting_since: Date;
  new_messages: number;
  new_ids: string[];
  ids: string[];
  ready: number;
};

/** A comment or a mention of Instagram that came from a post (`comment:…`,
 *  `mention:…`, as `instagram` saves them): it is public, so nobody waits
 *  for a direct message about it, and our public answer is no answer to the
 *  person's direct messages either. */
const isPostMessage = (alias: string) => Prisma.sql`(
  COALESCE(${Prisma.raw(alias)}.wa_message_id, '') LIKE 'comment:%'
  OR COALESCE(${Prisma.raw(alias)}.wa_message_id, '') LIKE 'mention:%')`;

interface ChannelRules {
  /** Only the chats whose 24 h window is open. */
  onlyOpen: boolean;
  /** A notice (`system`) that came is nothing a person waits for. */
  skipNotices: boolean;
}

/**
 * One row per message that waits for an answer, on any channel. The rules are
 * in `IRepliesRepository`. What was already done about them is on the chat,
 * and each is compared with when the message was stored: `announced` is one
 * stored up to `chat.announced_at`, and one stored up to `chat.dismissed_at`
 * is left out. `reserved` is of the whole chat.
 *
 * Every message of ours is a row of `message`. One that Pingo sent is there
 * from the moment it is accepted (`sent.at`, by when it was stored): it
 * answers unless it failed, or expired before it left, even if nothing has
 * failed it yet. An `UNCERTAIN` one may have arrived, so it answers. One that
 * was typed on the phone, or on the Instagram app (`source = 'phone'`),
 * answers what came before it, by the channel's clock. The row that carries a
 * reaction or a delete of ours is no answer.
 *
 * MATERIALIZED and OFFSET 0 are not decoration: without them, Postgres can find
 * a chat's answers again for every message, which takes minutes with a busy
 * group. `from_at` keeps each read short: an older message
 * only matters if it arrived more than a day late, after a Pingo answer, and
 * then it counts as answered.
 */
const waitingMessages =
  ({ onlyOpen, skipNotices }: ChannelRules) =>
  (deviceId: string, { since, now }: WaitingWindow): Prisma.Sql => Prisma.sql`
  WITH accepted AS MATERIALIZED (
    SELECT c.id AS chat_id, sent.at,
           c.announced_at, c.reserved_until, c.dismissed_at,
           GREATEST(${since}::timestamp, sent.at - interval '1 day') AS from_at
    FROM chat c
    CROSS JOIN LATERAL (
      SELECT max(o.created_at) AS at
      FROM message o
      WHERE o.chat_id = c.id
        AND o.occurred_at >= ${since}::timestamp
        AND o.type = 'OUTBOUND'
        AND o.source IS DISTINCT FROM 'phone'
        AND ${notACarrier("o")}
        AND o.status IS DISTINCT FROM 'FAILED'
        AND NOT ${isPostMessage("o")}
        AND (o.status IS DISTINCT FROM 'PENDING' OR o.expires_at IS NULL
             OR o.expires_at > ${now}::timestamp)
    ) sent
    WHERE c.device_id = ${deviceId}
      AND c.last_inbound_at >= ${since}::timestamp
      ${onlyOpen ? Prisma.sql`AND c.close_window_at > ${now}::timestamp` : Prisma.empty}
  ),
  answered AS MATERIALIZED (
    SELECT accepted.*, typed.occurred_at AS typed_at
    FROM accepted
    LEFT JOIN LATERAL (
      SELECT p.occurred_at
      FROM message p
      WHERE p.chat_id = accepted.chat_id
        AND p.occurred_at >= accepted.from_at
        AND p.type = 'OUTBOUND'
        AND p.source = 'phone'
        AND ${notACarrier("p")}
        AND NOT ${isPostMessage("p")}
      ORDER BY p.occurred_at DESC
      LIMIT 1
    ) typed ON true
  )
  SELECT m.id, m.chat_id, m.occurred_at, m.created_at,
         COALESCE(m.created_at <= answered.announced_at, false) AS announced,
         COALESCE(answered.reserved_until > ${now}::timestamp, false) AS reserved
  FROM answered
  CROSS JOIN LATERAL (
    SELECT id, chat_id, occurred_at, created_at
    FROM message w
    WHERE chat_id = answered.chat_id
      AND occurred_at >= GREATEST(answered.from_at, answered.typed_at)
      AND type = 'INBOUND'
      -- A reaction of the person is a row too, and waits for nothing.
      AND ${notACarrier("w")}
      ${skipNotices ? Prisma.sql`AND content_type <> 'system'` : Prisma.empty}
      AND NOT ${isPostMessage("w")}
      AND (answered.at IS NULL OR created_at > answered.at)
      AND (answered.typed_at IS NULL OR occurred_at > answered.typed_at)
      AND (answered.dismissed_at IS NULL OR created_at > answered.dismissed_at)
    OFFSET 0
  ) m`;

const WAITING_MESSAGES: Record<
  DeviceType,
  ReturnType<typeof waitingMessages>
> = {
  WHATSAPP: waitingMessages({ onlyOpen: false, skipNotices: false }),
  // A closed chat still takes a template.
  WHATSAPP_OFFICIAL: waitingMessages({ onlyOpen: false, skipNotices: true }),
  // Nothing at all reaches a person on Instagram once the window closes.
  INSTAGRAM: waitingMessages({ onlyOpen: true, skipNotices: true }),
};

/** Room for the lock and two statements. */
const TRANSACTION_TIMEOUT_MS = 15_000;

/** Runs `work` without JIT, which takes far longer to compile these queries
 *  than they take to run. Postgres itself ends a slow one: if only Prisma
 *  gave up, the query would go on. */
function run<T>(
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SET LOCAL jit = off`;
      await tx.$executeRaw`SET LOCAL statement_timeout = '4s'`;
      return work(tx);
    },
    { timeout: TRANSACTION_TIMEOUT_MS },
  );
}

/** Serializes what announces, reserves or dismisses in a device. Each change
 *  must then read in its own statement, to see what was committed while it
 *  waited. The connector never takes this lock. */
async function lock(
  tx: Prisma.TransactionClient,
  deviceId: string,
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`replies:${deviceId}`}, 0))`;
}

/**
 * The chats named by `ids` (a query of chat ids), locked in the order of their
 * ids before any of them is written. Whoever stores a message holds its chat
 * (the connector locks two when it merges them, in that same order), so
 * writing several in any other order could deadlock with it.
 */
const lockedChats = (ids: Prisma.Sql): Prisma.Sql => Prisma.sql`
  locked AS MATERIALIZED (
    SELECT id FROM chat WHERE id IN (${ids}) ORDER BY id FOR UPDATE
  )`;

/** Marks as announced, in each locked chat, the messages of `rows` (a CTE with
 *  `chat_id` and `created_at`): the ones stored up to the newest of them. */
const announcedUpTo = (
  rows: string,
  also: Prisma.Sql,
): Prisma.Sql => Prisma.sql`
  UPDATE chat SET
    announced_at = GREATEST(chat.announced_at, seen.at)
    ${also}
  FROM (
    SELECT r.chat_id, max(r.created_at) AS at
    FROM ${Prisma.raw(rows)} r JOIN locked ON locked.id = r.chat_id
    GROUP BY r.chat_id
  ) seen
  WHERE chat.id = seen.chat_id`;

@injectable()
export class PrismaRepliesRepository implements IRepliesRepository {
  private toEntity(row: WaitingRow): WaitingChat {
    return {
      chat: new Chat({
        id: row.id,
        type: row.type,
        deviceId: row.device_id,
        jid: row.jid,
        phone: row.phone,
        name: row.name,
        username: row.username,
        isGroup: row.is_group,
        lastMessageAt: row.last_message_at,
        lastInboundAt: row.last_inbound_at,
        unreadCount: row.unread_count,
        windowClosesAt: row.close_window_at,
      }),
      waitingSince: row.waiting_since,
      newMessages: row.new_messages,
      messageIds: row.ids,
      newMessageIds: row.new_ids,
    };
  }

  async listWaiting(
    deviceId: string,
    filter: ListWaitingFilter,
  ): Promise<WaitingChatsPage> {
    const { now, allowedRecipients, limit, messagesPerChat, reserveUntil } =
      filter;
    const reserve = reserveUntil
      ? Prisma.sql`
        , ${lockedChats(Prisma.sql`SELECT id FROM chosen`)}
        , reserved AS (
          ${announcedUpTo("waiting", Prisma.sql`, reserved_until = ${reserveUntil}::timestamp`)}
        )`
      : Prisma.empty;
    try {
      const rows = await run(async (tx) => {
        if (reserveUntil) await lock(tx, deviceId);
        // One statement, so a message that arrives meanwhile is either shown
        // and reserved, or neither.
        return tx.$queryRaw<WaitingRow[]>`
          WITH waiting AS MATERIALIZED (${WAITING_MESSAGES[filter.type](deviceId, filter)}),
          chosen AS MATERIALIZED (
            SELECT c.id, c.type, c.device_id, c.jid, c.phone, c.name, c.username, c.is_group,
                   c.last_message_at, c.last_inbound_at, c.unread_count,
                   c.close_window_at,
                   COALESCE(c.close_window_at <= ${now}::timestamp, false) AS closed,
                   min(w.occurred_at) AS waiting_since,
                   count(*)::int AS new_messages,
                   (array_agg(w.id ORDER BY w.occurred_at DESC, w.id DESC))[1:${messagesPerChat}::int] AS new_ids,
                   count(*) OVER ()::int AS ready
            FROM waiting w
            JOIN chat c ON c.id = w.chat_id
            -- A deleted chat waits for nobody; a new message brings it back.
            WHERE c.deleted_at IS NULL
              AND (cardinality(${allowedRecipients}::text[]) = 0
                OR COALESCE(c.jid, c.id) = ANY(${allowedRecipients}::text[])
                OR c.phone = ANY(${allowedRecipients}::text[]))
            GROUP BY c.id
            HAVING NOT bool_or(w.reserved)
            ORDER BY closed, waiting_since, c.jid, c.id
            LIMIT ${limit}
          )
          ${reserve}
          SELECT chosen.*, newest.ids
          FROM chosen
          CROSS JOIN LATERAL (
            SELECT array_agg(m.id ORDER BY m.occurred_at, m.id) AS ids
            FROM (
              SELECT id, occurred_at
              FROM message
              WHERE chat_id = chosen.id
                AND ${notACarrier("message")}
              ORDER BY occurred_at DESC, id DESC
              LIMIT ${messagesPerChat}
            ) m
          ) newest
          ORDER BY chosen.closed, chosen.waiting_since, chosen.jid, chosen.id`;
      });
      return {
        chats: rows.map((row) => this.toEntity(row)),
        hasMore: (rows[0]?.ready ?? 0) > rows.length,
      };
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async dismiss(
    deviceId: string,
    chatId: string,
    lastMessageId: string,
    window: WaitingWindow,
  ): Promise<number> {
    try {
      return await run(async (tx) => {
        await lock(tx, deviceId);
        // The chat forgets what it had stored up to that message. The count
        // is of the ones that waited: the statement reads before it writes.
        const [dismissed] = await tx.$queryRaw<{ messages: number }[]>`
          WITH waiting AS MATERIALIZED (${WAITING_MESSAGES[window.type](deviceId, window)}),
          seen AS MATERIALIZED (
            SELECT created_at FROM message
            WHERE id = ${lastMessageId} AND chat_id = ${chatId}
              AND device_id = ${deviceId}
          ),
          dismissed AS (
            UPDATE chat SET
              dismissed_at = GREATEST(chat.dismissed_at, seen.created_at),
              -- Whoever had it is done with it: a later message is for anyone.
              reserved_until = NULL
            FROM seen
            WHERE chat.id = ${chatId} AND chat.device_id = ${deviceId}
          )
          SELECT count(*)::int AS messages
          FROM waiting w JOIN seen ON w.created_at <= seen.created_at
          WHERE w.chat_id = ${chatId}`;
        return dismissed?.messages ?? 0;
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async announce(
    deviceId: string,
    window: WaitingWindow,
    decide: Parameters<IRepliesRepository["announce"]>[2],
  ): Promise<boolean> {
    const unannounced = Prisma.sql`
      WITH waiting AS MATERIALIZED (${WAITING_MESSAGES[window.type](deviceId, window)}),
      unannounced AS MATERIALIZED (
        SELECT id, chat_id, occurred_at, created_at FROM waiting
        WHERE NOT announced AND NOT reserved
      )`;
    try {
      return await run(async (tx) => {
        await lock(tx, deviceId);
        const [summary] = await tx.$queryRaw<
          { chats: number; waiting_since: Date | null }[]
        >`
          ${unannounced}
          SELECT count(DISTINCT chat_id)::int AS chats,
                 min(occurred_at) AS waiting_since
          FROM unannounced`;
        if (!summary?.waiting_since) return false;
        const found: UnannouncedSummary = {
          chats: summary.chats,
          waitingSince: summary.waiting_since,
        };
        const event = decide(found);
        if (!event) return false;

        // It can also mark a message stored since the summary. That is fine:
        // the agent lists the chats after this, so it gets that message too.
        await tx.$executeRaw`
          ${unannounced},
          ${lockedChats(Prisma.sql`SELECT chat_id FROM unannounced`)}
          ${announcedUpTo("unannounced", Prisma.empty)}`;
        await appendDeviceEvent(tx, deviceId, "chats.waiting", event);
        return true;
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }
}
