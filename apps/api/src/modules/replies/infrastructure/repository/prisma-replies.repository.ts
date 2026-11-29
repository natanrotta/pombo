import { injectable } from "tsyringe";
import { appendDeviceEvent } from "@core/database/append-device-event";
import { prisma } from "@core/database/prisma/prisma-client";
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
  | "device_id"
  | "jid"
  | "phone"
  | "name"
  | "is_group"
  | "last_message_at"
  | "last_inbound_at"
> & {
  waiting_since: Date;
  new_messages: number;
  new_ids: string[];
  ids: string[];
  ready: number;
};

/**
 * One row per message that waits for an answer. The rules are in
 * `IRepliesRepository`.
 *
 * A message and its place in the queue have the same `wa_message_id`: that is
 * how what was typed on the phone is told apart from what Pingo sent. Something
 * Pingo sent before its recipient's LID was known keeps the phone JID.
 *
 * MATERIALIZED and OFFSET 0 are not decoration: without them, Postgres can find
 * a chat's answers again for every message, or read all the notices for each
 * one (it does when its statistics still say the table is empty). Either takes
 * minutes with a busy group. `from_at` keeps each read short: an older message
 * only matters if it arrived more than a day late, after a Pingo answer, and
 * then it counts as answered.
 */
const waitingMessages = (
  deviceId: string,
  { since, now }: WaitingWindow,
): Prisma.Sql => Prisma.sql`
  WITH accepted AS MATERIALIZED (
    SELECT c.jid, sent.at,
           GREATEST(${since}::timestamp, sent.at - interval '1 day') AS from_at
    FROM chat c
    CROSS JOIN LATERAL (
      SELECT max(o.created_at) AS at
      FROM outbox_message o
      WHERE o.device_id = c.device_id
        AND o.to_jid IN (c.jid, c.phone || '@s.whatsapp.net')
        AND o.status <> 'FAILED'
        AND NOT (o.status IN ('HELD', 'PENDING')
          AND o.expires_at <= ${now}::timestamp)
    ) sent
    WHERE c.device_id = ${deviceId}
      AND c.last_inbound_at >= ${since}::timestamp
  ),
  answered AS MATERIALIZED (
    SELECT accepted.*, typed.sent_at AS typed_at
    FROM accepted
    LEFT JOIN LATERAL (
      SELECT p.sent_at
      FROM message p
      WHERE p.device_id = ${deviceId}
        AND p.chat_jid = accepted.jid
        AND p.sent_at >= accepted.from_at
        AND p.from_me
        AND NOT EXISTS (
          SELECT 1 FROM outbox_message o
          WHERE o.wa_message_id = p.wa_message_id
            AND o.device_id = p.device_id
            AND o.status <> 'FAILED')
      ORDER BY p.sent_at DESC
      LIMIT 1
    ) typed ON true
  )
  SELECT m.id, m.chat_jid, m.sent_at, n.announced_at,
         COALESCE(n.reserved_until > ${now}::timestamp, false) AS reserved
  FROM answered
  CROSS JOIN LATERAL (
    SELECT id, chat_jid, sent_at
    FROM message
    WHERE device_id = ${deviceId}
      AND chat_jid = answered.jid
      AND sent_at >= GREATEST(answered.from_at, answered.typed_at)
      AND NOT from_me
      AND type <> 'reaction'
      AND (answered.at IS NULL OR created_at > answered.at)
      AND (answered.typed_at IS NULL OR sent_at > answered.typed_at)
    OFFSET 0
  ) m
  LEFT JOIN LATERAL (
    SELECT announced_at, reserved_until, dismissed_at
    FROM reply_notice
    WHERE message_id = m.id
    OFFSET 0
  ) n ON true
  WHERE n.dismissed_at IS NULL`;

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

/** Serializes what changes the notices of a device. Each change must then read
 *  in its own statement, to see what was committed while it waited. The
 *  connector never takes this lock. */
async function lock(
  tx: Prisma.TransactionClient,
  deviceId: string,
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`replies:${deviceId}`}, 0))`;
}

@injectable()
export class PrismaRepliesRepository implements IRepliesRepository {
  private toEntity(row: WaitingRow): WaitingChat {
    return {
      chat: new Chat({
        deviceId: row.device_id,
        jid: row.jid,
        phone: row.phone,
        name: row.name,
        isGroup: row.is_group,
        lastMessageAt: row.last_message_at,
        lastInboundAt: row.last_inbound_at,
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
        , reserved AS (
          INSERT INTO reply_notice
            (message_id, device_id, announced_at, reserved_until, created_at)
          SELECT w.id, ${deviceId}, ${now}::timestamp, ${reserveUntil}::timestamp, ${now}::timestamp
          FROM waiting w JOIN chosen ON chosen.jid = w.chat_jid
          ON CONFLICT (message_id) DO UPDATE SET
            announced_at = COALESCE(reply_notice.announced_at, EXCLUDED.announced_at),
            reserved_until = EXCLUDED.reserved_until
        )`
      : Prisma.empty;
    try {
      const rows = await run(async (tx) => {
        if (reserveUntil) await lock(tx, deviceId);
        // One statement, so a message that arrives meanwhile is either shown
        // and reserved, or neither.
        return tx.$queryRaw<WaitingRow[]>`
          WITH waiting AS MATERIALIZED (${waitingMessages(deviceId, filter)}),
          chosen AS MATERIALIZED (
            SELECT c.device_id, c.jid, c.phone, c.name, c.is_group,
                   c.last_message_at, c.last_inbound_at,
                   min(w.sent_at) AS waiting_since,
                   count(*)::int AS new_messages,
                   (array_agg(w.id ORDER BY w.sent_at DESC, w.id DESC))[1:${messagesPerChat}::int] AS new_ids,
                   count(*) OVER ()::int AS ready
            FROM waiting w
            JOIN chat c ON c.device_id = ${deviceId} AND c.jid = w.chat_jid
            WHERE cardinality(${allowedRecipients}::text[]) = 0
              OR c.jid = ANY(${allowedRecipients}::text[])
              OR c.phone = ANY(${allowedRecipients}::text[])
            GROUP BY c.device_id, c.jid
            HAVING NOT bool_or(w.reserved)
            ORDER BY waiting_since, c.jid
            LIMIT ${limit}
          )
          ${reserve}
          SELECT chosen.*, newest.ids
          FROM chosen
          CROSS JOIN LATERAL (
            SELECT array_agg(m.id ORDER BY m.sent_at, m.id) AS ids
            FROM (
              SELECT id, sent_at
              FROM message
              WHERE device_id = chosen.device_id
                AND chat_jid = chosen.jid
                AND type <> 'reaction'
              ORDER BY sent_at DESC, id DESC
              LIMIT ${messagesPerChat}
            ) m
          ) newest
          ORDER BY chosen.waiting_since, chosen.jid`;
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
    chatJid: string,
    lastMessageId: string,
    window: WaitingWindow,
  ): Promise<number> {
    const { now } = window;
    try {
      return await run(async (tx) => {
        await lock(tx, deviceId);
        return tx.$executeRaw`
          WITH waiting AS (${waitingMessages(deviceId, window)})
          INSERT INTO reply_notice
            (message_id, device_id, dismissed_at, created_at)
          SELECT w.id, ${deviceId}, ${now}::timestamp, ${now}::timestamp
          FROM waiting w
          JOIN message seen
            ON seen.id = ${lastMessageId}
            AND seen.device_id = ${deviceId}
            AND seen.chat_jid = w.chat_jid
          WHERE w.chat_jid = ${chatJid}
            AND (w.sent_at, w.id) <= (seen.sent_at, seen.id)
          ON CONFLICT (message_id) DO UPDATE SET
            dismissed_at = EXCLUDED.dismissed_at`;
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
    const { now } = window;
    const unannounced = Prisma.sql`
      WITH waiting AS MATERIALIZED (${waitingMessages(deviceId, window)}),
      unannounced AS (
        SELECT id, chat_jid, sent_at FROM waiting
        WHERE announced_at IS NULL
          AND chat_jid NOT IN (SELECT chat_jid FROM waiting WHERE reserved)
      )`;
    try {
      return await run(async (tx) => {
        await lock(tx, deviceId);
        const [summary] = await tx.$queryRaw<
          { chats: number; waiting_since: Date | null }[]
        >`
          ${unannounced}
          SELECT count(DISTINCT chat_jid)::int AS chats,
                 min(sent_at) AS waiting_since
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
          ${unannounced}
          INSERT INTO reply_notice
            (message_id, device_id, announced_at, created_at)
          SELECT id, ${deviceId}, ${now}::timestamp, ${now}::timestamp
          FROM unannounced
          ON CONFLICT (message_id) DO UPDATE SET
            announced_at = EXCLUDED.announced_at`;
        await appendDeviceEvent(tx, deviceId, "chats.waiting", event);
        return true;
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async purge(before: Date): Promise<number> {
    try {
      const { count } = await prisma.reply_notice.deleteMany({
        where: { created_at: { lt: before } },
      });
      return count;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }
}
