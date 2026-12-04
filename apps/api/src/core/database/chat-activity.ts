import { Prisma } from "@generated/prisma/client";
import { isCarrier } from "./reaction-carrier";

/** A message that was just stored, as its chat needs to know it. */
export interface StoredActivity {
  chatId: string;
  direction: "INBOUND" | "OUTBOUND";
  contentType: string;
  /** The provider's id; null for a send that has none yet. */
  waMessageId: string | null;
  occurredAt: Date;
}

/** The first message the person sent after `after` that waits for an answer:
 *  not a reaction, not a system notice, and not a comment or a mention of a
 *  post (`comment:…`, `mention:…`), which is public. Read from the index of
 *  the chat (`chat_id`, `occurred_at`, `id`). */
const firstWaitingAfter = (
  chatId: Prisma.Sql,
  after: Prisma.Sql,
) => Prisma.sql`(
  SELECT w.occurred_at FROM message w
  WHERE w.chat_id = ${chatId} AND w.occurred_at > ${after}
    AND w.type = 'INBOUND'
    AND w.content_type NOT IN ('reaction', 'system')
    AND COALESCE(w.wa_message_id, '') NOT LIKE 'comment:%'
    AND COALESCE(w.wa_message_id, '') NOT LIKE 'mention:%'
  ORDER BY w.occurred_at, w.id
  LIMIT 1)`;

/**
 * What a new message changes in its chat, besides the preview and the unread
 * count (those are the trigger `message_sync_chat`). Call it once for each row
 * of `message` that was really inserted, after it, in its transaction and with
 * the chat locked:
 *
 * - a deleted chat comes back (not for the carrier of a reaction or a revoke);
 * - an inbound comment or mention puts the chat in the "Mídias" tab;
 * - `waiting_since` is the first message the person sent after our last one
 *   (`answered_at`), null when nobody waits. A message saved late, older than
 *   our answer, does not reopen the wait, and an answer saved late can come
 *   between two of theirs. A failed send still counts as an answer. A
 *   reaction, a system notice and a comment or a mention of a post neither
 *   wait nor answer.
 *
 * The connector runs the same statement for what it stores (`trackChat`, in
 * `apps/connector/internal/db/messages.go`): change both together.
 */
export async function recordChatActivity(
  tx: Prisma.TransactionClient,
  { chatId, direction, contentType, waMessageId, occurredAt }: StoredActivity,
): Promise<void> {
  if (isCarrier(contentType)) return;
  const isInbound = direction === "INBOUND";
  const isOfPost = /^(comment|mention):/.test(waMessageId ?? "");
  const marksPosts =
    isInbound &&
    contentType !== "system" &&
    (isOfPost || contentType === "comment" || contentType === "mention");
  const counts = contentType !== "system" && !isOfPost;
  const at = Prisma.sql`${occurredAt}::timestamp(3)`;
  await tx.$executeRaw`
    UPDATE chat SET
      deleted_at = NULL,
      has_post_messages = has_post_messages OR ${marksPosts},
      waiting_since = CASE
        WHEN NOT ${counts} OR answered_at >= ${at} THEN waiting_since
        WHEN ${isInbound} THEN LEAST(waiting_since, ${at})
        WHEN waiting_since > ${at} THEN waiting_since
        WHEN waiting_since IS NULL THEN NULL
        ELSE ${firstWaitingAfter(Prisma.sql`chat.id`, at)} END,
      answered_at = CASE
        WHEN ${counts && !isInbound} THEN GREATEST(answered_at, ${at})
        ELSE answered_at END
    WHERE id = ${chatId}`;
}

/**
 * Two chats of one person became one: call it after the messages of `fromId`
 * moved to `intoId` and before `fromId` is deleted, with both locked. The chat
 * that stays has the last answer of the two, waits since the first message
 * after it, and is in the "Mídias" tab if either was. As `mergeChats` in the
 * connector.
 */
export async function mergeChatActivity(
  tx: Prisma.TransactionClient,
  fromId: string,
  intoId: string,
): Promise<void> {
  await tx.$executeRaw`
    UPDATE chat c SET
      answered_at = GREATEST(c.answered_at, old.answered_at),
      has_post_messages = c.has_post_messages OR old.has_post_messages,
      waiting_since = ${firstWaitingAfter(
        Prisma.sql`c.id`,
        Prisma.sql`COALESCE(GREATEST(c.answered_at, old.answered_at), '-infinity')`,
      )},
      -- What was announced, reserved or dismissed in either still is.
      announced_at = GREATEST(c.announced_at, old.announced_at),
      reserved_until = GREATEST(c.reserved_until, old.reserved_until),
      dismissed_at = GREATEST(c.dismissed_at, old.dismissed_at)
    FROM chat old
    WHERE c.id = ${intoId} AND old.id = ${fromId}`;
}
