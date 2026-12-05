import { randomUUID } from "node:crypto";
import {
  mergeChatActivity,
  recordChatActivity,
} from "@core/database/chat-activity";
import type { StoredContent, StoredMessageSource } from "@pingo/shared-types";
import type { Prisma } from "@generated/prisma/client";
import { parseJson } from "@shared/util/parse-json";
import type { InstagramTarget } from "@modules/instagram/domain/repository/instagram-accounts-repository.interface";

type Tx = Prisma.TransactionClient;

/*
 * Every transaction that changes an Instagram chat, its messages or its place in
 * the queue locks, in this order: the username (`lockUsername`), the chat, the
 * rows of the queue, the messages, and the event stream. Any other order can
 * deadlock with these.
 */

/** The chat of a person, locked, created when it is the first time. */
export async function resolveChat(
  tx: Tx,
  { accountId, deviceId }: Pick<InstagramTarget, "accountId" | "deviceId">,
  igsid: string,
): Promise<{ id: string; needsProfile: boolean }> {
  // The upsert locks the row, and two messages of a new person at once never
  // create two chats. A chat with no username yet (new, or Meta did not answer
  // before) needs the person's profile, even with a name: the username is what
  // joins their comments and mentions to it.
  const [row] = await tx.$queryRaw<{ id: string; needs_profile: boolean }[]>`
    INSERT INTO chat (id, account_id, device_id, type, igsid)
    VALUES (${randomUUID()}, ${accountId}, ${deviceId}, 'INSTAGRAM', ${igsid})
    ON CONFLICT (device_id, igsid) DO UPDATE SET igsid = EXCLUDED.igsid
    RETURNING id, (username IS NULL) AS needs_profile`;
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
  return lockFoundChat(tx, deviceId, async () => {
    const [row] = await tx.$queryRaw<{ chat_id: string }[]>`
      SELECT chat_id FROM message WHERE id = ${messageId}`;
    return row?.chat_id ?? null;
  });
}

/**
 * Locks the chat that `find` names, and returns it; null when `find` finds
 * none. A merge (a username chat joining a chat of direct messages) can move
 * what `find` looks at while this waits for the old chat, which is then gone:
 * it looks again, so the move is not taken for "gone". With the chat locked no
 * merge can move it any more, and a second look that agrees is final.
 */
export async function lockFoundChat(
  tx: Tx,
  deviceId: string,
  find: () => Promise<string | null>,
): Promise<string | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const chatId = await find();
    if (chatId === null) return null;
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT 1 FROM chat
      WHERE id = ${chatId} AND device_id = ${deviceId}
      FOR UPDATE`;
    if (rows.length > 0 && (await find()) === chatId) return chatId;
  }
  return null;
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

/** Serializes who looks for, creates or merges the chat of a username. Taken
 *  again in the same transaction, it is already held. */
export async function lockUsername(
  tx: Tx,
  deviceId: string,
  username: string,
): Promise<void> {
  const key = `instagram-username:${deviceId}:${username.toLowerCase()}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
}

/**
 * The chat of a person's direct messages, as `resolveChat`. When that chat
 * does not know their username yet (Meta did not give their profile: a token
 * without the Page, a limit), a comment of theirs may: Meta gives a comment's
 * author the same id as the direct messages. Then the chat takes that username,
 * and the chat of their comments and mentions joins it.
 */
export async function resolvePersonChat(
  tx: Tx,
  target: Pick<InstagramTarget, "accountId" | "deviceId">,
  igsid: string,
): Promise<{ id: string; needsProfile: boolean }> {
  const { deviceId } = target;
  const [known] = await tx.$queryRaw<{ username: string | null }[]>`
    SELECT username FROM chat WHERE device_id = ${deviceId} AND igsid = ${igsid}`;
  const commented = known?.username
    ? null
    : await usernameOfAuthor(tx, deviceId, igsid);
  // The username first, as every transaction that may merge.
  if (commented !== null) await lockUsername(tx, deviceId, commented);
  const chat = await resolveChat(tx, target, igsid);
  if (commented === null || !chat.needsProfile) return chat;
  await adoptUsernameChat(tx, deviceId, chat.id, commented);
  await tx.$executeRaw`
    UPDATE chat SET username = COALESCE(username, ${commented})
    WHERE id = ${chat.id}`;
  return { id: chat.id, needsProfile: false };
}

/** The username of the newest comment of a person, by the id Meta gave its
 *  author. */
async function usernameOfAuthor(
  tx: Tx,
  deviceId: string,
  authorId: string,
): Promise<string | null> {
  const [row] = await tx.$queryRaw<{ content: string }[]>`
    SELECT content FROM message
    WHERE device_id = ${deviceId} AND sender_jid = ${authorId}
      AND type = 'INBOUND' AND content_type IN ('comment', 'mention')
      AND deleted_at IS NULL
    ORDER BY occurred_at DESC, id
    LIMIT 1`;
  return (
    parseJson<StoredContent>(row?.content ?? "{}")?.instagram?.post?.username ??
    null
  );
}

/**
 * The chat of whoever wrote a comment or a mention, locked. The one of their
 * direct messages when Meta gave the author the same id as there (it does, for
 * an Instagram-scoped id): it learns the username, and the chat that only had
 * it joins. Else the chat of direct messages that has their username, or else
 * the one that only has the username, created the first time.
 */
export async function resolveUsernameChat(
  tx: Tx,
  { accountId, deviceId }: Pick<InstagramTarget, "accountId" | "deviceId">,
  username: string,
  authorId: string | null = null,
): Promise<string> {
  await lockUsername(tx, deviceId, username);
  if (authorId !== null) {
    const [person] = await tx.$queryRaw<
      { id: string; username: string | null }[]
    >`
      SELECT id, username FROM chat
      WHERE device_id = ${deviceId} AND type = 'INSTAGRAM' AND igsid = ${authorId}
      FOR UPDATE`;
    if (person) {
      if (person.username?.toLowerCase() !== username.toLowerCase()) {
        // New to the chat, or the person changed it: Meta's comment is now.
        await adoptUsernameChat(tx, deviceId, person.id, username);
        await tx.$executeRaw`
          UPDATE chat SET username = ${username} WHERE id = ${person.id}`;
      }
      return person.id;
    }
  }
  const [found] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM chat
    WHERE device_id = ${deviceId} AND type = 'INSTAGRAM'
      AND lower(username) = lower(${username})
    ORDER BY (igsid IS NULL), last_message_at DESC NULLS LAST, id
    LIMIT 1
    FOR UPDATE`;
  if (found) return found.id;
  const [created] = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO chat (id, account_id, device_id, type, username)
    VALUES (${randomUUID()}, ${accountId}, ${deviceId}, 'INSTAGRAM', ${username})
    RETURNING id`;
  return created!.id;
}

/**
 * A chat of direct messages learned the person's username: the chat that only
 * had that username (their comments and mentions) joins it, and goes away.
 * Nothing happens when there is none. Returns the id of the chat that was
 * merged.
 */
export async function adoptUsernameChat(
  tx: Tx,
  deviceId: string,
  chatId: string,
  username: string,
): Promise<string | null> {
  await lockUsername(tx, deviceId, username);
  const rows = await tx.$queryRaw<{ id: string; igsid: string | null }[]>`
    SELECT id, igsid FROM chat
    WHERE device_id = ${deviceId} AND type = 'INSTAGRAM'
      AND (id = ${chatId}
        OR (igsid IS NULL AND lower(username) = lower(${username})))
    ORDER BY id
    FOR UPDATE`;
  const into = rows.find((row) => row.id === chatId);
  const from = rows.find((row) => row.id !== chatId && row.igsid === null);
  if (!into || !from) return null;
  await mergeChat(tx, from.id, into.id);
  return from.id;
}

/** Both are locked. The unread count and the preview follow the messages
 *  (the trigger `message_sync_chat`). */
async function mergeChat(tx: Tx, from: string, into: string): Promise<void> {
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
      -- A live chat that merges in keeps the one that stays live.
      deleted_at = CASE WHEN old.deleted_at IS NULL THEN NULL ELSE c.deleted_at END
    FROM chat old
    WHERE c.id = ${into} AND old.id = ${from}`;
  await mergeChatActivity(tx, from, into);
  // A comment that both have keeps its answers, on the copy that stays.
  await tx.$executeRaw`
    UPDATE message r SET reply_to_message_id = kept.id
    FROM message gone
    JOIN message kept
      ON kept.chat_id = ${into} AND kept.wa_message_id = gone.wa_message_id
    WHERE gone.chat_id = ${from} AND r.chat_id = ${into}
      AND r.reply_to_message_id = gone.id`;
  await tx.$executeRaw`DELETE FROM chat WHERE id = ${from}`;
}

/** The id of a comment or a mention as a message of the chat. Meta's ids of
 *  direct messages never have a colon. */
export const postMessageId = (
  kind: "comment" | "mention",
  externalId: string,
): string => `${kind}:${externalId}`;

/**
 * A comment or a mention in the chat, locked by the caller. It moves the chat
 * up and is its newest message, but it is not a direct message: neither the
 * 24 h window nor `last_inbound_at` change. Ours (`source`) is a public answer:
 * when its echo came first, the second save says who posted it. Returns its id
 * and whether it is new. `created_at`: see `core/database/stored-at.ts`.
 */
export async function savePostMessage(
  tx: Tx,
  { accountId, deviceId }: Pick<InstagramTarget, "accountId" | "deviceId">,
  chatId: string,
  message: {
    /** Chosen by the caller when what it says names it. */
    id?: string;
    type: "comment" | "mention";
    waMessageId: string;
    content: StoredContent;
    /** The id Meta gave who wrote it, when it is not ours. */
    senderId?: string | null;
    /** The comment that one of ours answers. */
    replyToMessageId?: string | null;
    /** Null for one of the person's. */
    source: StoredMessageSource | null;
    sentByUserId: string | null;
    occurredAt: Date;
  },
): Promise<{ id: string; isNew: boolean }> {
  const isOurs = message.source !== null;
  const [saved] = await tx.$queryRaw<{ id: string; is_new: boolean }[]>`
    INSERT INTO message
      (id, account_id, device_id, chat_id, type, content_type, content,
       wa_message_id, sender_jid, reply_to_message_id, source, sent_by_user_id,
       status, occurred_at, created_at)
    VALUES
      (${message.id ?? randomUUID()}, ${accountId}, ${deviceId}, ${chatId},
       ${isOurs ? "OUTBOUND" : "INBOUND"}::message_direction,
       ${message.type}::message_content_type, ${JSON.stringify(message.content)},
       ${message.waMessageId}, ${message.senderId ?? null},
       ${message.replyToMessageId ?? null}, ${message.source}::message_source,
       ${message.sentByUserId}, ${isOurs ? "SERVER_ACK" : null}::message_status,
       ${message.occurredAt}, clock_timestamp())
    ON CONFLICT (chat_id, wa_message_id) DO UPDATE SET
      source = CASE WHEN EXCLUDED.source IS NULL OR EXCLUDED.source = 'phone'
        THEN message.source ELSE EXCLUDED.source END,
      sent_by_user_id = COALESCE(EXCLUDED.sent_by_user_id, message.sent_by_user_id)
    RETURNING id, (xmax = 0) AS is_new`;
  await tx.$executeRaw`
    UPDATE chat SET
      last_message_at = GREATEST(last_message_at, ${message.occurredAt}::timestamp)
    WHERE id = ${chatId}`;
  if (saved!.is_new) {
    await recordChatActivity(tx, {
      chatId,
      direction: isOurs ? "OUTBOUND" : "INBOUND",
      contentType: message.type,
      waMessageId: message.waMessageId,
      occurredAt: message.occurredAt,
    });
  }
  return { id: saved!.id, isNew: saved!.is_new };
}
