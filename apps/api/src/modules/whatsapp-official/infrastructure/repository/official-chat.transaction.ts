import { randomUUID } from "node:crypto";
import {
  moveMessageReactions,
  settlePersonReactor,
} from "@core/database/save-message-reaction";
import type { Prisma } from "@generated/prisma/client";
import type { OfficialTarget } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import type { OfficialIdentity } from "@modules/whatsapp-official/domain/repository/official-inbox-repository.interface";

type Tx = Prisma.TransactionClient;

interface ChatRow {
  id: string;
  bsuid: string | null;
  phone: string | null;
  last_inbound_at: Date | null;
}

interface Hints {
  /** When the person was like this. */
  seenAt?: Date;
  /** The id the person had before: that chat is theirs too. */
  previousBsuid?: string;
  /** A chat that is known to be this person's, whatever it says. It must have no
   *  BSUID, or the one of the identity. */
  knownChatId?: string;
}

/*
 * Every transaction that changes an official chat, its messages or its place in
 * the queue locks, in this order: the identities, the chats (by id), the rows of
 * the queue, the messages, and the event stream. Any other order can deadlock
 * with these.
 */

/**
 * The chat of a person, locked. It creates the chat, or completes it, or merges
 * two that turned out to be of one person: one known only by phone (we wrote
 * first), and one by BSUID (they wrote, without showing their phone).
 *
 * A phone that shows up with another BSUID belongs to somebody else now, so the
 * old chat keeps its messages and loses the phone.
 */
export async function resolveChat(
  tx: Tx,
  { accountId, deviceId }: OfficialTarget,
  { bsuid, phone, username = null, name = null }: OfficialIdentity,
  { seenAt, previousBsuid, knownChatId }: Hints = {},
): Promise<string> {
  // Two messages of a new person at once must not create two chats.
  await lockIdentities(tx, deviceId, [bsuid, previousBsuid, phone]);
  const rows = await tx.$queryRaw<ChatRow[]>`
    SELECT id, bsuid, phone, last_inbound_at FROM chat
    WHERE device_id = ${deviceId}
      AND type = 'WHATSAPP_OFFICIAL'
      AND (bsuid IN (${bsuid}, ${previousBsuid ?? null})
        OR phone = ${phone}
        OR id = ${knownChatId ?? null})
    ORDER BY id
    FOR UPDATE`;

  // A late message does not bring back an old name, or a phone that may belong
  // to somebody else by now.
  const current = rows.find((row) => bsuid !== null && row.bsuid === bsuid);
  const isLate =
    seenAt && current?.last_inbound_at && current.last_inbound_at > seenAt;
  if (isLate && current.phone !== null) return current.id;

  const isSamePerson = (row: ChatRow): boolean =>
    bsuid === null ||
    row.bsuid === null ||
    row.bsuid === bsuid ||
    row.bsuid === previousBsuid;
  const same = rows.filter(isSamePerson);
  const owner =
    same.find((row) => bsuid !== null && row.bsuid === bsuid) ??
    // Found by the old id or by the phone: it knows more than a chat that only
    // has the phone somebody typed.
    same.find((row) => row.bsuid !== null) ??
    same.find((row) => row.id === knownChatId) ??
    same[0];

  for (const row of rows) {
    if (row === owner) continue;
    if (owner && isSamePerson(row)) {
      await mergeChat(tx, row.id, owner.id);
    } else if (row.phone === phone) {
      // It is identified by its BSUID, or it would be the same person.
      await tx.chat.update({ where: { id: row.id }, data: { phone: null } });
    }
  }
  if (owner) {
    const isRenamed =
      previousBsuid !== undefined && owner.bsuid === previousBsuid;
    await tx.chat.update({
      where: { id: owner.id },
      data: {
        ...(bsuid === null ? {} : { bsuid }),
        // After a change of number, the old one is not theirs any more.
        ...(phone !== null ? { phone } : isRenamed ? { phone: null } : {}),
        ...(username === null ? {} : { username }),
        ...(name === null ? {} : { name }),
      },
    });
    return owner.id;
  }
  const { id } = await tx.chat.create({
    data: {
      id: randomUUID(),
      account_id: accountId,
      device_id: deviceId,
      type: "WHATSAPP_OFFICIAL",
      bsuid,
      phone,
      username,
      name,
    },
    select: { id: true },
  });
  return id;
}

/** Locks the chat of a message and returns it. Null when the message is gone. */
export async function lockChatOf(
  tx: Tx,
  deviceId: string,
  messageId: string,
): Promise<string | null> {
  // A merge can move the message while this waits for the old chat, which is
  // then gone: the second look finds the new one.
  for (let attempt = 0; attempt < 3; attempt++) {
    const [row] = await tx.$queryRaw<{ id: string }[]>`
      SELECT c.id FROM chat c
      WHERE c.device_id = ${deviceId}
        AND c.id = (SELECT chat_id FROM message WHERE id = ${messageId})
      FOR UPDATE OF c`;
    if (!row) continue;
    const message = await tx.message.findUnique({
      where: { id: messageId },
      select: { chat_id: true },
    });
    if (message?.chat_id === row.id) return row.id;
  }
  return null;
}

export async function lockChat(
  tx: Tx,
  deviceId: string,
  chatId: string,
): Promise<boolean> {
  const rows = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM chat
    WHERE id = ${chatId} AND device_id = ${deviceId}
      AND type = 'WHATSAPP_OFFICIAL'
    FOR UPDATE`;
  return rows.length > 0;
}

/**
 * Meta says that the window is closed, and Meta is right. Not if the person
 * wrote after we asked: that opened it again.
 */
export async function closeWindow(
  tx: Tx,
  chatId: string,
  askedAt: Date,
): Promise<void> {
  await tx.$executeRaw`
    UPDATE chat SET close_window_at = ${askedAt}
    WHERE id = ${chatId}
      AND close_window_at > ${askedAt}
      AND close_window_at - interval '24 hours' <= ${askedAt}`;
}

async function lockIdentities(
  tx: Tx,
  deviceId: string,
  identities: (string | null | undefined)[],
): Promise<void> {
  const keys = identities
    .flatMap((identity) =>
      identity ? [`official-chat:${deviceId}:${identity}`] : [],
    )
    .sort();
  for (const key of new Set(keys)) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
  }
}

/** Both are locked. */
async function mergeChat(tx: Tx, from: string, into: string): Promise<void> {
  await tx.$executeRaw`
    UPDATE whatsapp_official_outbox SET chat_id = ${into} WHERE chat_id = ${from}`;
  // One that is in both stays in the old chat, and goes away with it.
  await tx.$executeRaw`
    UPDATE message m SET chat_id = ${into}
    WHERE m.chat_id = ${from}
      AND NOT EXISTS (
        SELECT 1 FROM message o
        WHERE o.chat_id = ${into} AND o.wa_message_id = m.wa_message_id)`;
  // GREATEST ignores the nulls.
  await tx.$executeRaw`
    UPDATE chat c SET
      name = COALESCE(c.name, old.name),
      username = COALESCE(c.username, old.username),
      last_message_at = GREATEST(c.last_message_at, old.last_message_at),
      last_inbound_at = GREATEST(c.last_inbound_at, old.last_inbound_at),
      close_window_at = GREATEST(c.close_window_at, old.close_window_at),
      -- The moved messages do not fire message_revive_chat (an UPDATE): a
      -- live chat that merges in keeps the one that stays live.
      deleted_at = CASE WHEN old.deleted_at IS NULL THEN NULL ELSE c.deleted_at END
    FROM chat old
    WHERE c.id = ${into} AND old.id = ${from}`;
  await moveMessageReactions(tx, from, into);
  const [old] = await tx.$queryRaw<{ phone: string | null }[]>`
    DELETE FROM chat WHERE id = ${from} RETURNING phone`;
  // Only now is it free: two chats cannot have it at once.
  const [kept] = await tx.$queryRaw<{ person: string }[]>`
    UPDATE chat SET phone = COALESCE(phone, ${old?.phone ?? null}) WHERE id = ${into}
    RETURNING COALESCE(bsuid, phone, id) AS person`;
  // The person's reactions that came from the old chat are the ones of the
  // chat that stays, by the id it has now (`saveReaction` settles a later
  // change of it): newest wins where both had one.
  if (kept) await settlePersonReactor(tx, into, kept.person);
}
