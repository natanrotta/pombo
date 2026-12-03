import { injectable } from "tsyringe";
import type { DeviceType } from "@pingo/shared-types";
import { appendDeviceEvent } from "@core/database/append-device-event";
import { deleteInBatches } from "@core/database/delete-in-batches";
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
    SELECT c.id AS chat_id, c.jid, sent.at,
           GREATEST(${since}::timestamp, sent.at - interval '1 day') AS from_at
    FROM chat c
    CROSS JOIN LATERAL (
      SELECT max(o.created_at) AS at
      FROM outbox_message o
      WHERE o.device_id = c.device_id
        AND o.to_jid IN (c.jid, c.phone || '@s.whatsapp.net')
        AND o.status <> 'FAILED'
        AND NOT (o.status = 'PENDING' AND o.expires_at <= ${now}::timestamp)
    ) sent
    WHERE c.device_id = ${deviceId}
      AND c.last_inbound_at >= ${since}::timestamp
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
        AND NOT EXISTS (
          SELECT 1 FROM outbox_message o
          WHERE o.wa_message_id = p.wa_message_id
            AND o.device_id = p.device_id
            AND o.status <> 'FAILED')
      ORDER BY p.occurred_at DESC
      LIMIT 1
    ) typed ON true
  )
  SELECT m.id, m.chat_id, m.occurred_at, n.announced_at,
         COALESCE(n.reserved_until > ${now}::timestamp, false) AS reserved
  FROM answered
  CROSS JOIN LATERAL (
    SELECT id, chat_id, occurred_at
    FROM message
    WHERE chat_id = answered.chat_id
      AND occurred_at >= GREATEST(answered.from_at, answered.typed_at)
      AND type = 'INBOUND'
      AND (answered.at IS NULL OR created_at > answered.at)
      AND (answered.typed_at IS NULL OR occurred_at > answered.typed_at)
    OFFSET 0
  ) m
  LEFT JOIN LATERAL (
    SELECT announced_at, reserved_until, dismissed_at
    FROM reply_notice
    WHERE message_id = m.id
    OFFSET 0
  ) n ON true
  WHERE n.dismissed_at IS NULL`;

/**
 * The same rows, for an official or an Instagram device, each with its own send
 * queue. Here every message of ours is a row of `message` from the moment it is
 * accepted, with its status, and nobody types on a phone (what is typed on the
 * Instagram app counts as ours: it arrives as an echo). An `UNCERTAIN` one may have arrived, so it counts as an answer. One
 * that expired before it left does not, even if no worker has failed it yet. The
 * notes above about MATERIALIZED, OFFSET 0 and `from_at` also apply.
 */
/** A comment or a mention of Instagram that came from a post (`comment:…`,
 *  `mention:…`, as `instagram` saves them): it is public, so nobody waits
 *  for a direct message about it, and our public answer is no answer to the
 *  person's direct messages either. */
const isPostMessage = (alias: string) => Prisma.sql`(
  COALESCE(${Prisma.raw(alias)}.wa_message_id, '') LIKE 'comment:%'
  OR COALESCE(${Prisma.raw(alias)}.wa_message_id, '') LIKE 'mention:%')`;

const queuedWaitingMessages =
  (queue: Prisma.Sql, { onlyOpen }: { onlyOpen: boolean }) =>
  (deviceId: string, { since, now }: WaitingWindow): Prisma.Sql => Prisma.sql`
  WITH answered AS MATERIALIZED (
    SELECT c.id AS chat_id, sent.at,
           GREATEST(${since}::timestamp, sent.at - interval '1 day') AS from_at
    FROM chat c
    LEFT JOIN LATERAL (
      SELECT o.created_at AS at
      FROM message o
      WHERE o.chat_id = c.id
        AND o.occurred_at >= ${since}::timestamp
        AND o.type = 'OUTBOUND'
        -- The reaction we sent is no answer.
        AND ${notACarrier("o")}
        AND o.status IS DISTINCT FROM 'FAILED'
        AND NOT ${isPostMessage("o")}
        AND NOT EXISTS (
          SELECT 1 FROM ${queue} q
          WHERE q.id = o.id
            AND q.status = 'PENDING'
            AND q.expires_at <= ${now}::timestamp)
      ORDER BY o.occurred_at DESC
      LIMIT 1
    ) sent ON true
    WHERE c.device_id = ${deviceId}
      AND c.last_inbound_at >= ${since}::timestamp
      ${onlyOpen ? Prisma.sql`AND c.close_window_at > ${now}::timestamp` : Prisma.empty}
  )
  SELECT m.id, m.chat_id, m.occurred_at, n.announced_at,
         COALESCE(n.reserved_until > ${now}::timestamp, false) AS reserved
  FROM answered
  CROSS JOIN LATERAL (
    SELECT id, chat_id, occurred_at
    FROM message w
    WHERE chat_id = answered.chat_id
      AND occurred_at >= answered.from_at
      AND type = 'INBOUND'
      AND content_type <> 'system'
      AND NOT ${isPostMessage("w")}
      AND (answered.at IS NULL OR created_at > answered.at)
    OFFSET 0
  ) m
  LEFT JOIN LATERAL (
    SELECT announced_at, reserved_until, dismissed_at
    FROM reply_notice
    WHERE message_id = m.id
    OFFSET 0
  ) n ON true
  WHERE n.dismissed_at IS NULL`;

const WAITING_MESSAGES: Record<DeviceType, typeof waitingMessages> = {
  WHATSAPP: waitingMessages,
  // A closed chat still takes a template.
  WHATSAPP_OFFICIAL: queuedWaitingMessages(
    Prisma.raw("whatsapp_official_outbox"),
    { onlyOpen: false },
  ),
  // Nothing at all reaches a person on Instagram once the window closes.
  INSTAGRAM: queuedWaitingMessages(Prisma.raw("instagram_outbox"), {
    onlyOpen: true,
  }),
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
        , reserved AS (
          INSERT INTO reply_notice
            (message_id, device_id, announced_at, reserved_until, created_at)
          SELECT w.id, ${deviceId}, ${now}::timestamp, ${reserveUntil}::timestamp, ${now}::timestamp
          FROM waiting w JOIN chosen ON chosen.id = w.chat_id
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
    const { now } = window;
    try {
      return await run(async (tx) => {
        await lock(tx, deviceId);
        return tx.$executeRaw`
          WITH waiting AS (${WAITING_MESSAGES[window.type](deviceId, window)})
          INSERT INTO reply_notice
            (message_id, device_id, dismissed_at, created_at)
          SELECT w.id, ${deviceId}, ${now}::timestamp, ${now}::timestamp
          FROM waiting w
          JOIN message seen
            ON seen.id = ${lastMessageId}
            AND seen.chat_id = w.chat_id
          WHERE w.chat_id = ${chatId}
            AND (w.occurred_at, w.id) <= (seen.occurred_at, seen.id)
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
      WITH waiting AS MATERIALIZED (${WAITING_MESSAGES[window.type](deviceId, window)}),
      unannounced AS (
        SELECT id, chat_id, occurred_at FROM waiting
        WHERE announced_at IS NULL
          AND chat_id NOT IN (SELECT chat_id FROM waiting WHERE reserved)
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
      return await deleteInBatches((limit) =>
        prisma.reply_notice.deleteMany({
          where: { created_at: { lt: before } },
          limit,
        }),
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }
}
