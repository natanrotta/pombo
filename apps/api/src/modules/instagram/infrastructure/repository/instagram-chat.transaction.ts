import { randomUUID } from "node:crypto";
import type { Prisma } from "@generated/prisma/client";
import type { InstagramTarget } from "@modules/instagram/domain/repository/instagram-accounts-repository.interface";

type Tx = Prisma.TransactionClient;

/*
 * Every transaction that changes an Instagram chat, its messages or its place in
 * the queue locks, in this order: the chat, the rows of the queue, the
 * messages, and the event stream. Any other order can deadlock with these.
 */

/** The chat of a person, locked, created when it is the first time. */
export async function resolveChat(
  tx: Tx,
  { accountId, deviceId }: Pick<InstagramTarget, "accountId" | "deviceId">,
  igsid: string,
): Promise<{ id: string; needsProfile: boolean }> {
  // The upsert locks the row, and two messages of a new person at once never
  // create two chats. A chat with no name yet (new, or Meta did not answer
  // before) needs the person's profile.
  const [row] = await tx.$queryRaw<{ id: string; needs_profile: boolean }[]>`
    INSERT INTO chat (id, account_id, device_id, type, igsid)
    VALUES (${randomUUID()}, ${accountId}, ${deviceId}, 'INSTAGRAM', ${igsid})
    ON CONFLICT (device_id, igsid) DO UPDATE SET igsid = EXCLUDED.igsid
    RETURNING id, (name IS NULL AND username IS NULL) AS needs_profile`;
  return { id: row!.id, needsProfile: row!.needs_profile };
}

/** The chat of a person, locked; null when there is none. */
export async function lockPersonChat(
  tx: Tx,
  deviceId: string,
  igsid: string,
): Promise<string | null> {
  const [row] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM chat
    WHERE device_id = ${deviceId} AND igsid = ${igsid}
    FOR UPDATE`;
  return row?.id ?? null;
}

export async function lockChat(
  tx: Tx,
  deviceId: string,
  chatId: string,
): Promise<boolean> {
  const rows = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM chat
    WHERE id = ${chatId} AND device_id = ${deviceId} AND type = 'INSTAGRAM'
    FOR UPDATE`;
  return rows.length > 0;
}

/** Locks the chat of a message and returns it. Null when the message is gone. */
export async function lockChatOf(
  tx: Tx,
  deviceId: string,
  messageId: string,
): Promise<string | null> {
  const [row] = await tx.$queryRaw<{ id: string }[]>`
    SELECT c.id FROM chat c
    WHERE c.device_id = ${deviceId}
      AND c.id = (SELECT chat_id FROM message WHERE id = ${messageId})
    FOR UPDATE OF c`;
  return row?.id ?? null;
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
