import { randomUUID } from "node:crypto";
import type { Prisma } from "@generated/prisma/client";
import { appendDeviceEvent } from "./append-device-event";

/** A reaction as the provider told it. */
export interface ReactionWrite {
  accountId: string;
  deviceId: string;
  /** Locked by the caller. */
  chatId: string;
  /** `null` in an official or Instagram chat. */
  chatJid: string | null;
  /** The provider's id of the message it reacts to. */
  targetWaMessageId: string;
  /** Who reacted, stable for the same person in this chat
   *  (`message_reaction.reactor`). */
  reactor: string;
  fromMe: boolean;
  /** The provider's id of who reacted, for the event. `null` for ours. */
  sender: string | null;
  senderName: string | null;
  /** Empty when it was removed. */
  emoji: string;
  /** By the provider's clock. */
  occurredAt: Date;
}

/** The reactor of the number or account itself. */
export const OWN_REACTOR = "me";

/**
 * Keeps the newest reaction of a person to a message. A reaction to a message
 * that is not stored is kept too, since the read finds it by the provider's id.
 *
 * A removal is kept as a tombstone (a row with an empty emoji, which no read
 * shows and the purge deletes), so an older reaction that arrives late still
 * finds something newer and changes nothing. The incoming one wins when it is
 * newer, or on the same instant (the providers count in seconds) when the
 * stored one is a live reaction it changes: a removal wins a tie, and between
 * two emojis the last to arrive does. A tombstone loses no tie, so the same
 * removal and an add of that second cannot bring it back.
 *
 * Only when the emoji that people see changed does it add the event
 * `message.reaction`: a redelivery adds none, and neither does the removal of
 * a reaction that nobody saw. The connector does the same (`saveReaction`, in
 * apps/connector/internal/db): change both together. Like `appendDeviceEvent`,
 * it MUST be the last thing in the transaction. Returns whether it changed.
 *
 * `stored` reads the row as it was before this statement (one snapshot for
 * the whole statement): no other writer can change it meanwhile, since the
 * caller holds the chat.
 */
export async function saveMessageReaction(
  tx: Prisma.TransactionClient,
  reaction: ReactionWrite,
): Promise<boolean> {
  const { chatId, targetWaMessageId, reactor, occurredAt } = reaction;
  const [saved] = await tx.$queryRaw<
    { before: string | null; after: string }[]
  >`
    WITH stored AS (
      SELECT emoji FROM message_reaction
      WHERE chat_id = ${chatId}
        AND target_wa_message_id = ${targetWaMessageId}
        AND reactor = ${reactor}
    ), saved AS (
      INSERT INTO message_reaction
        (id, account_id, device_id, chat_id, target_wa_message_id, reactor,
         from_me, sender_name, emoji, occurred_at, updated_at)
      VALUES
        (${randomUUID()}, ${reaction.accountId}, ${reaction.deviceId},
         ${chatId}, ${targetWaMessageId}, ${reactor}, ${reaction.fromMe},
         ${reaction.senderName}, ${reaction.emoji}, ${occurredAt}, now())
      ON CONFLICT (chat_id, target_wa_message_id, reactor) DO UPDATE SET
        emoji = EXCLUDED.emoji,
        from_me = EXCLUDED.from_me,
        sender_name = COALESCE(EXCLUDED.sender_name, message_reaction.sender_name),
        occurred_at = EXCLUDED.occurred_at,
        updated_at = now()
      WHERE message_reaction.occurred_at < EXCLUDED.occurred_at
         OR (message_reaction.occurred_at = EXCLUDED.occurred_at
             AND message_reaction.emoji <> ''
             AND message_reaction.emoji <> EXCLUDED.emoji)
      RETURNING emoji
    )
    SELECT (SELECT emoji FROM stored) AS before, emoji AS after FROM saved`;
  // Older than what is stored, or the same emoji again.
  if (!saved || (saved.before ?? "") === saved.after) return false;

  const [target] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM message
    WHERE chat_id = ${chatId} AND wa_message_id = ${targetWaMessageId}`;
  await appendDeviceEvent(tx, reaction.deviceId, "message.reaction", {
    chatId,
    chatJid: reaction.chatJid,
    messageId: target?.id ?? null,
    targetWaMessageId,
    emoji: reaction.emoji,
    fromMe: reaction.fromMe,
    sender: reaction.sender,
    senderName: reaction.senderName,
  });
  return true;
}

/**
 * Two chats turned out to be one person's: the reactions of the one that goes
 * away join the other one before it is deleted (the foreign key would delete
 * them). Where both have one for the same person and message, the newest stays
 * (a tombstone too). Both chats are locked by the caller.
 */
export async function moveMessageReactions(
  tx: Prisma.TransactionClient,
  fromChatId: string,
  intoChatId: string,
): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO message_reaction
      (id, account_id, device_id, chat_id, target_wa_message_id, reactor,
       from_me, sender_name, emoji, occurred_at, created_at, updated_at)
    SELECT gen_random_uuid()::text, account_id, device_id, ${intoChatId},
           target_wa_message_id, reactor, from_me, sender_name, emoji,
           occurred_at, created_at, now()
    FROM message_reaction
    WHERE chat_id = ${fromChatId}
    ON CONFLICT (chat_id, target_wa_message_id, reactor) DO UPDATE SET
      emoji = EXCLUDED.emoji,
      from_me = EXCLUDED.from_me,
      sender_name = COALESCE(EXCLUDED.sender_name, message_reaction.sender_name),
      occurred_at = EXCLUDED.occurred_at,
      updated_at = now()
    WHERE message_reaction.occurred_at < EXCLUDED.occurred_at`;
}

/**
 * A chat of one person (official): every reaction that is not ours becomes
 * `person`'s, the id the chat has now, so the same person never has two rows
 * for one message after the chat learned another id or took in another chat.
 * Where two collide, the newest stays. The chat is locked by the caller.
 */
export async function settlePersonReactor(
  tx: Prisma.TransactionClient,
  chatId: string,
  person: string,
): Promise<void> {
  await tx.$executeRaw`
    WITH moved AS (
      DELETE FROM message_reaction
      WHERE chat_id = ${chatId} AND reactor NOT IN (${OWN_REACTOR}, ${person})
      RETURNING *
    )
    INSERT INTO message_reaction
      (id, account_id, device_id, chat_id, target_wa_message_id, reactor,
       from_me, sender_name, emoji, occurred_at, created_at, updated_at)
    SELECT DISTINCT ON (target_wa_message_id)
           gen_random_uuid()::text, account_id, device_id, chat_id,
           target_wa_message_id, ${person}, from_me, sender_name, emoji,
           occurred_at, created_at, now()
    FROM moved
    ORDER BY target_wa_message_id, occurred_at DESC, updated_at DESC
    ON CONFLICT (chat_id, target_wa_message_id, reactor) DO UPDATE SET
      emoji = EXCLUDED.emoji,
      from_me = EXCLUDED.from_me,
      sender_name = COALESCE(EXCLUDED.sender_name, message_reaction.sender_name),
      occurred_at = EXCLUDED.occurred_at,
      updated_at = now()
    WHERE message_reaction.occurred_at < EXCLUDED.occurred_at`;
}
