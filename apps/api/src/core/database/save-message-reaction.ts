import type { Prisma } from "@generated/prisma/client";
import { appendDeviceEvent } from "./append-device-event";
import { recordChatActivity } from "./chat-activity";

/** What a reaction row has in `message.content`. */
export const reactionContent = (emoji: string): string =>
  JSON.stringify({ reaction: { emoji } });

/** The emoji of a reaction row; empty when it removed one. */
export function reactionEmojiOf(content: string): string {
  try {
    const parsed = JSON.parse(content) as { reaction?: { emoji?: unknown } };
    return typeof parsed.reaction?.emoji === "string"
      ? parsed.reaction.emoji
      : "";
  } catch {
    return "";
  }
}

/** The reaction of one side of a chat of one person to a message. */
export interface ReactionOf {
  deviceId: string;
  /** Locked by the caller. */
  chatId: string;
  /** `null` in an official or Instagram chat. */
  chatJid: string | null;
  /** The provider's id of the message it reacts to. */
  targetWaMessageId: string;
  fromMe: boolean;
  /** The provider's id of who reacted, for the event. `null` for ours. */
  sender: string | null;
  senderName: string | null;
}

/** A reaction as the provider told it. */
export interface ReactionWrite extends ReactionOf {
  accountId: string;
  /** The provider's id of the reaction itself: a redelivery stores nothing. */
  waMessageId: string;
  /** Empty when it was removed. */
  emoji: string;
  /** By the provider's clock. */
  occurredAt: Date;
}

/**
 * The emoji that a message shows from one side of a chat of one person (an
 * official or Instagram chat has no group): the one of the newest `reaction`
 * row of that side, empty when there is none or it was removed. One that Pingo
 * sends counts once the channel took it. The read of a conversation
 * (`PrismaConversationsRepository`) and the connector (`shownReaction`, in
 * apps/connector/internal/db) decide the same way: change them together.
 */
export async function shownReaction(
  tx: Prisma.TransactionClient,
  { chatId, targetWaMessageId, fromMe }: ReactionOf,
): Promise<string> {
  const [newest] = await tx.$queryRaw<{ content: string }[]>`
    SELECT content FROM message
    WHERE chat_id = ${chatId}
      AND content_type = 'reaction'
      AND target_wa_message_id = ${targetWaMessageId}
      AND type = ${fromMe ? "OUTBOUND" : "INBOUND"}::message_direction
      AND (status IS NULL
           OR status NOT IN ('PENDING', 'SENDING', 'FAILED', 'UNCERTAIN'))
    ORDER BY occurred_at DESC, created_at DESC, id DESC
    LIMIT 1`;
  return newest ? reactionEmojiOf(newest.content) : "";
}

/**
 * Runs `change`, which stores a reaction row or settles the send of one, and
 * adds the event `message.reaction` only when the emoji that people see
 * changed: a redelivery adds none, and neither does an older reaction that
 * arrives late or the removal of one that nobody saw. Like
 * `appendDeviceEvent`, it MUST be the last thing in the transaction. Returns
 * whether it changed.
 */
export async function tellReactionChange(
  tx: Prisma.TransactionClient,
  reaction: ReactionOf,
  change: () => Promise<void>,
): Promise<boolean> {
  const before = await shownReaction(tx, reaction);
  await change();
  const after = await shownReaction(tx, reaction);
  if (before === after) return false;

  const [target] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM message
    WHERE chat_id = ${reaction.chatId}
      AND wa_message_id = ${reaction.targetWaMessageId}`;
  await appendDeviceEvent(tx, reaction.deviceId, "message.reaction", {
    chatId: reaction.chatId,
    chatJid: reaction.chatJid,
    messageId: target?.id ?? null,
    targetWaMessageId: reaction.targetWaMessageId,
    emoji: after,
    fromMe: reaction.fromMe,
    sender: reaction.sender,
    senderName: reaction.senderName,
  });
  return true;
}

/**
 * Stores a reaction that arrived as a row of `message`: an event, never a
 * message of the chat. Nothing is replaced: what the target shows is the
 * newest row of each side, so a removal is a row with an empty emoji and an
 * older one that arrives late changes nothing. A reaction to a message that is
 * not stored is kept too, since the read finds it by the provider's id.
 * Returns whether what people see changed (see `tellReactionChange`, whose
 * rule about being last it shares).
 */
export async function saveMessageReaction(
  tx: Prisma.TransactionClient,
  reaction: ReactionWrite,
): Promise<boolean> {
  const { chatId, targetWaMessageId, occurredAt } = reaction;
  const direction = reaction.fromMe ? "OUTBOUND" : "INBOUND";
  return tellReactionChange(tx, reaction, async () => {
    const stored = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO message
        (id, account_id, device_id, chat_id, type, content_type, content,
         wa_message_id, sender_jid, sender_name, target_wa_message_id,
         reply_to_message_id, occurred_at, created_at, updated_at)
      VALUES
        (gen_random_uuid()::text, ${reaction.accountId}, ${reaction.deviceId},
         ${chatId}, ${direction}::message_direction, 'reaction',
         ${reactionContent(reaction.emoji)}, ${reaction.waMessageId},
         ${reaction.sender}, ${reaction.senderName}, ${targetWaMessageId},
         (SELECT id FROM message
          WHERE chat_id = ${chatId} AND wa_message_id = ${targetWaMessageId}),
         ${occurredAt}, clock_timestamp(), clock_timestamp())
      ON CONFLICT (chat_id, wa_message_id) DO NOTHING
      RETURNING id`;
    if (stored.length === 0) return;
    await recordChatActivity(tx, {
      chatId,
      direction,
      contentType: "reaction",
      waMessageId: reaction.waMessageId,
      occurredAt,
    });
  });
}
