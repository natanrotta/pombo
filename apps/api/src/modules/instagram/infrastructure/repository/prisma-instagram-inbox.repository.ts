import { randomUUID } from "node:crypto";
import { recordChatActivity } from "@core/database/chat-activity";
import { injectable } from "tsyringe";
import type { InstagramPostRef, StoredContent } from "@pingo/shared-types";
import { appendDeviceEvent } from "@core/database/append-device-event";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { saveMessageReaction } from "@core/database/save-message-reaction";
import { Prisma } from "@generated/prisma/client";
import { notACarrier } from "@core/database/reaction-carrier";
import { statusesBefore } from "@modules/conversations/domain/value-object/status-order";
import type { InstagramTarget } from "@modules/instagram/domain/repository/instagram-accounts-repository.interface";
import type {
  IInstagramInboxRepository,
  InboxOutcome,
} from "@modules/instagram/domain/repository/instagram-inbox-repository.interface";
import type {
  InstagramMessage,
  InstagramMessagePart,
} from "@modules/instagram/domain/value-object/instagram-webhook";
import { parseJson } from "@shared/util/parse-json";
import {
  adoptUsernameChat,
  lockFoundChat,
  lockPersonChat,
  lockUsername,
  postMessageId,
  resolveChat,
  resolvePersonChat,
  savePostMessage,
} from "./instagram-chat.transaction";

type Tx = Prisma.TransactionClient;

const WINDOW_MS = 24 * 60 * 60 * 1000;

/** The rows of one message of Meta's: `mid`, and `mid#1`… for its other files. */
const rowsOf = (mid: string) => Prisma.sql`
  (wa_message_id = ${mid} OR wa_message_id LIKE ${`${escapeLike(mid)}#%`})`;

const escapeLike = (value: string): string => value.replace(/[\\%_]/g, "\\$&");

/** The id that Meta's send answers with is "new_ig_dm_item:…" in base64; its
 *  echo comes with another one ("ig_dm_item:…"). */
const SEND_ID_PREFIX = "bmV3X";
/** How far from the send its echo may be: seconds, in practice. */
const ECHO_WINDOW_MS = 2 * 60 * 1000;

@injectable()
export class PrismaInstagramInboxRepository implements IInstagramInboxRepository {
  async saveMessage(
    target: InstagramTarget,
    message: InstagramMessage,
  ): Promise<{ outcome: InboxOutcome; chatId: string; needsProfile: boolean }> {
    try {
      return await prisma.$transaction(async (tx) => {
        const chat = await resolvePersonChat(tx, target, message.peer);
        const outcome = message.isDeleted
          ? await this.delete(tx, target.deviceId, chat.id, message)
          : message.isEcho
            ? await this.saveEcho(tx, target, chat.id, message)
            : await this.saveReceived(tx, target, chat.id, message);
        return { outcome, chatId: chat.id, needsProfile: chat.needsProfile };
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async saveEdit(
    { deviceId }: InstagramTarget,
    edit: { peer: string; mid: string; text: string | null; occurredAt: Date },
  ): Promise<InboxOutcome> {
    try {
      return await prisma.$transaction(async (tx) => {
        const chatId = await lockPersonChat(tx, deviceId, edit.peer);
        if (!chatId) return "unknown";
        const [edited] = await tx.$queryRaw<
          { id: string; content_type: InstagramMessagePart["type"] }[]
        >`
          UPDATE message SET
            content = CASE WHEN ${edit.text}::text IS NULL THEN content
              ELSE jsonb_set(content::jsonb, '{text}', to_jsonb(${edit.text}::text))::text END,
            edited_at = ${edit.occurredAt}
          WHERE chat_id = ${chatId}
            AND wa_message_id = ${edit.mid}
            AND deleted_at IS NULL
            AND (edited_at IS NULL OR edited_at < ${edit.occurredAt})
          RETURNING id, content_type`;
        if (!edited) {
          // An older edit, or the message is not here yet.
          const found = await tx.message.count({
            where: { chat_id: chatId, wa_message_id: edit.mid },
          });
          return found > 0 ? "done" : "unknown";
        }
        await appendDeviceEvent(tx, deviceId, "message.updated", {
          messageId: edited.id,
          chatId,
          chatJid: null,
          messageType: edited.content_type,
          change: "edited",
        });
        return "done";
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async saveReaction(
    target: InstagramTarget,
    reaction: { peer: string; mid: string; emoji: string; occurredAt: Date },
  ): Promise<InboxOutcome> {
    const { accountId, deviceId } = target;
    try {
      return await prisma.$transaction(async (tx) => {
        const chatId = await lockPersonChat(tx, deviceId, reaction.peer);
        if (!chatId) return "unknown";
        // As before it stopped being a message: the chat moves up, but the
        // window stays as it is, and it is no preview.
        const [chat] = await tx.$queryRaw<{ name: string | null }[]>`
          UPDATE chat SET
            last_message_at = GREATEST(last_message_at, ${reaction.occurredAt}::timestamp)
          WHERE id = ${chatId}
          RETURNING name`;
        // A reaction to a message of several files is to its first one, `mid`.
        await saveMessageReaction(tx, {
          accountId,
          deviceId,
          chatId,
          chatJid: null,
          targetWaMessageId: reaction.mid,
          reactor: reaction.peer,
          fromMe: false,
          sender: reaction.peer,
          senderName: chat?.name ?? null,
          emoji: reaction.emoji,
          occurredAt: reaction.occurredAt,
        });
        return "done";
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async saveReceipt(
    { deviceId }: InstagramTarget,
    receipt: {
      peer: string;
      status: "READ" | "DELIVERY_ACK";
      mids: string[];
      watermark: Date;
    },
  ): Promise<InboxOutcome> {
    const { status, mids, watermark } = receipt;
    const from = statusesBefore(status).filter(
      // Not sent yet: nobody can have it.
      (before) => before !== "PENDING" && before !== "SENDING",
    );
    try {
      return await prisma.$transaction(async (tx): Promise<InboxOutcome> => {
        const chatId = await lockPersonChat(tx, deviceId, receipt.peer);
        if (!chatId) return "done";
        // The newest of what it names: everything sent before it is covered too.
        const [named] = await tx.$queryRaw<{ until: Date | null }[]>`
          SELECT max(occurred_at) AS until FROM message
          WHERE chat_id = ${chatId} AND wa_message_id = ANY(${mids}::text[])`;
        const until =
          named?.until && named.until > watermark ? named.until : watermark;
        // `message_live_updated` tells the dashboard of each status that moved.
        await tx.$executeRaw`
          UPDATE message SET
            status = ${status}::message_status,
            delivered_at = COALESCE(delivered_at, ${watermark}),
            read_at = CASE WHEN ${status} = 'READ'
              THEN COALESCE(read_at, ${watermark}) ELSE read_at END
          WHERE chat_id = ${chatId} AND type = 'OUTBOUND' AND deleted_at IS NULL
            AND occurred_at <= ${until}
            AND (status IS NULL OR status::text = ANY(${from}::text[]))`;
        return "done";
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async saveSentMessage(
    target: InstagramTarget,
    message: {
      person: string | null;
      interactionId: string;
      username: string | null;
      mid: string;
      text: string;
      source: "dashboard" | "api" | "mcp";
      sentByUserId: string | null;
      occurredAt: Date;
    },
  ): Promise<void> {
    const { accountId, deviceId } = target;
    try {
      await prisma.$transaction(async (tx) => {
        const chatId = await this.chatOfPrivateReply(tx, target, message);
        if (chatId === null) return;
        // Its echo, if it came first, did not know who sent it. `created_at`:
        // see `core/database/stored-at.ts`.
        const [saved] = await tx.$queryRaw<{ id: string; is_new: boolean }[]>`
          INSERT INTO message
            (id, account_id, device_id, chat_id, type, content_type, content,
             wa_message_id, source, sent_by_user_id, status, delivered_at,
             occurred_at, created_at)
          VALUES
            (${randomUUID()}, ${accountId}, ${deviceId}, ${chatId}, 'OUTBOUND',
             'text', ${JSON.stringify({ text: message.text })}, ${message.mid},
             ${message.source}::message_source, ${message.sentByUserId},
             'DELIVERY_ACK', ${message.occurredAt}, ${message.occurredAt},
             clock_timestamp())
          ON CONFLICT (chat_id, wa_message_id) DO UPDATE SET
            source = EXCLUDED.source, sent_by_user_id = EXCLUDED.sent_by_user_id
          RETURNING id, (xmax = 0) AS is_new`;
        await tx.$executeRaw`
          UPDATE chat SET
            last_message_at = GREATEST(last_message_at, ${message.occurredAt}::timestamp)
          WHERE id = ${chatId}`;
        if (!saved?.is_new) return;
        await recordChatActivity(tx, {
          chatId,
          direction: "OUTBOUND",
          contentType: "text",
          waMessageId: message.mid,
          occurredAt: message.occurredAt,
        });
        await appendDeviceEvent(tx, deviceId, "message.sent", {
          messageId: saved.id,
          chatId,
          chatJid: null,
          messageType: "text",
          origin: "pingo",
        });
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async savePublicReply(
    target: InstagramTarget,
    reply: {
      interactionId: string;
      commentId: string;
      text: string;
      source: "dashboard" | "api" | "mcp";
      sentByUserId: string | null;
      occurredAt: Date;
    },
  ): Promise<void> {
    const { deviceId } = target;
    try {
      await prisma.$transaction(async (tx) => {
        const chatId = await lockFoundChat(tx, deviceId, async () => {
          const [row] = await tx.$queryRaw<{ chat_id: string }[]>`
            SELECT m.chat_id FROM instagram_interaction i
            JOIN message m ON m.id = i.message_id
            WHERE i.id = ${reply.interactionId} AND i.device_id = ${deviceId}`;
          return row?.chat_id ?? null;
        });
        const answered =
          chatId &&
          (await tx.instagram_interaction.findUnique({
            where: { id: reply.interactionId },
            select: { media_id: true, permalink: true },
          }));
        if (!chatId || !answered) return;
        const post: InstagramPostRef = {
          interactionId: reply.interactionId,
          kind: "COMMENT",
          ...(answered.media_id === null ? {} : { mediaId: answered.media_id }),
          ...(answered.permalink === null
            ? {}
            : { permalink: answered.permalink }),
          username: target.username,
        };
        await savePostMessage(tx, target, chatId, {
          type: "comment",
          waMessageId: postMessageId("comment", reply.commentId),
          content: { text: reply.text, instagram: { post } },
          source: reply.source,
          sentByUserId: reply.sentByUserId,
          occurredAt: reply.occurredAt,
        });
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async saveProfile(
    deviceId: string,
    chatId: string,
    profile: { name: string | null; username: string | null },
  ): Promise<void> {
    try {
      await prisma.$transaction(async (tx) => {
        if (profile.username !== null) {
          await adoptUsernameChat(tx, deviceId, chatId, profile.username);
        }
        await tx.chat.updateMany({
          where: { id: chatId, device_id: deviceId, type: "INSTAGRAM" },
          data: {
            ...(profile.name === null ? {} : { name: profile.name }),
            ...(profile.username === null
              ? {}
              : { username: profile.username }),
          },
        });
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  /** The chat of the person when Meta said who it is: it takes over the chat
   *  of the comment, which only had their username. Otherwise the chat of the
   *  comment. Locked. */
  private async chatOfPrivateReply(
    tx: Tx,
    target: InstagramTarget,
    {
      person,
      interactionId,
      username,
    }: {
      person: string | null;
      interactionId: string;
      username: string | null;
    },
  ): Promise<string | null> {
    if (person === null) {
      const [row] = await tx.$queryRaw<{ id: string }[]>`
        SELECT c.id FROM chat c
        WHERE c.device_id = ${target.deviceId}
          AND c.id = (
            SELECT m.chat_id FROM instagram_interaction i
            JOIN message m ON m.id = i.message_id
            WHERE i.id = ${interactionId} AND i.device_id = ${target.deviceId})
        FOR UPDATE OF c`;
      return row?.id ?? null;
    }
    if (username !== null) await lockUsername(tx, target.deviceId, username);
    const chat = await resolveChat(tx, target, person);
    if (username === null) return chat.id;
    // A chat that already knows another username is somebody else's view of
    // the person: it is left as it is.
    const [known] = await tx.$queryRaw<{ username: string | null }[]>`
      SELECT username FROM chat WHERE id = ${chat.id}`;
    if (
      known?.username &&
      known.username.toLowerCase() !== username.toLowerCase()
    ) {
      return chat.id;
    }
    await adoptUsernameChat(tx, target.deviceId, chat.id, username);
    await tx.$executeRaw`
      UPDATE chat SET username = COALESCE(username, ${username})
      WHERE id = ${chat.id}`;
    return chat.id;
  }

  async markRead(deviceId: string, chatId: string, now: Date): Promise<number> {
    try {
      return await prisma.$transaction(async (tx) => {
        // The trigger changes the chat for each message: first the chat.
        await tx.$executeRaw`SELECT 1 FROM chat
          WHERE id = ${chatId} AND device_id = ${deviceId} FOR UPDATE`;
        const { count } = await tx.message.updateMany({
          where: {
            device_id: deviceId,
            chat_id: chatId,
            type: "INBOUND",
            read_at: null,
          },
          data: { read_at: now },
        });
        return count;
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findMediaUrl(
    deviceId: string,
    messageId: string,
  ): Promise<string | null> {
    try {
      const row = await prisma.message.findFirst({
        where: {
          id: messageId,
          device_id: deviceId,
          has_media: true,
          deleted_at: null,
          chat: { type: "INSTAGRAM" },
        },
        select: { raw: true },
      });
      const raw = row?.raw ? parseJson<{ url?: unknown }>(row.raw) : null;
      return typeof raw?.url === "string" ? raw.url : null;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  /** The person deleted it: it keeps its place, without what it said. */
  private async delete(
    tx: Tx,
    deviceId: string,
    chatId: string,
    { mid, occurredAt }: InstagramMessage,
  ): Promise<InboxOutcome> {
    const deleted = await tx.$queryRaw<
      { id: string; content_type: InstagramMessagePart["type"] }[]
    >`
      UPDATE message SET
        content = '{}', content_type = 'system', has_media = false,
        media_mime_type = NULL, media_size = NULL, raw = NULL,
        deleted_at = ${occurredAt}, deleted_scope = 'EVERYONE'
      WHERE chat_id = ${chatId} AND ${rowsOf(mid)} AND deleted_at IS NULL
      RETURNING id, content_type`;
    if (deleted.length === 0) {
      const found = await tx.message.count({
        where: { chat_id: chatId, wa_message_id: mid },
      });
      return found > 0 ? "done" : "unknown";
    }
    for (const row of deleted) {
      await appendDeviceEvent(tx, deviceId, "message.updated", {
        messageId: row.id,
        chatId,
        chatJid: null,
        messageType: row.content_type,
        change: "deleted",
      });
    }
    return "done";
  }

  private async saveReceived(
    tx: Tx,
    target: InstagramTarget,
    chatId: string,
    message: InstagramMessage,
  ): Promise<InboxOutcome> {
    const saved = await this.insertParts(tx, target, chatId, message, null);
    if (saved.length === 0) return "done"; // Meta sent it again
    // Meta's time, so a late delivery never gives more than 24 h. GREATEST
    // ignores the nulls, and makes the order of the messages irrelevant.
    const closesAt = new Date(message.occurredAt.getTime() + WINDOW_MS);
    await tx.$executeRaw`
      UPDATE chat SET
        last_message_at = GREATEST(last_message_at, ${message.occurredAt}::timestamp),
        last_inbound_at = GREATEST(last_inbound_at, ${message.occurredAt}::timestamp),
        close_window_at = GREATEST(close_window_at, ${closesAt}::timestamp)
      WHERE id = ${chatId}`;
    for (const part of saved) {
      await appendDeviceEvent(tx, target.deviceId, "message.received", {
        messageId: part.id,
        chatId,
        chatJid: null,
        messageType: part.type,
      });
    }
    return "done";
  }

  /**
   * What the account sent. Meta's send answers with an id of its own, and the
   * echo of that message comes with another: so one that Pingo sent is found
   * by the echo's id (already claimed, or Meta sent it again) or, failing
   * that, it is the oldest send of the chat that no echo claimed yet and that
   * says the same, sent around that time. That row takes the echo's id, which
   * is the one every later call of Meta's names. The echo may come before
   * Meta's answer to the send: the send is then still PENDING, and the echo
   * settles it. Anything else was typed on the Instagram app, or sent by
   * another tool.
   */
  private async saveEcho(
    tx: Tx,
    target: InstagramTarget,
    chatId: string,
    message: InstagramMessage,
  ): Promise<InboxOutcome> {
    const known = await tx.message.count({
      where: { chat_id: chatId, wa_message_id: message.mid },
    });
    if (known > 0) return "done";

    const ours = await this.claimSend(tx, chatId, message);
    if (ours) {
      await tx.message.update({
        where: { id: ours.id },
        data: { wa_message_id: message.mid },
      });
      // Instagram never says "delivered": its echo is as far as it goes
      // before the person sees it. Never back from a "seen" that came first.
      await tx.message.updateMany({
        where: {
          id: ours.id,
          OR: [
            { status: null },
            { status: { in: statusesBefore("DELIVERY_ACK") } },
          ],
        },
        data: { status: "DELIVERY_ACK", delivered_at: message.occurredAt },
      });
      // Meta's answer to the send did not come yet: its `complete` finds the
      // row settled, and tells nothing again.
      if (ours.isPending) {
        await appendDeviceEvent(tx, target.deviceId, "message.sent", {
          messageId: ours.id,
          chatId,
          chatJid: null,
          messageType: ours.type,
          origin: "pingo",
          outboxId: ours.id,
        });
      }
      return "done";
    }

    const saved = await this.insertParts(tx, target, chatId, message, "phone");
    if (saved.length === 0) return "done";
    await tx.$executeRaw`
      UPDATE chat SET
        last_message_at = GREATEST(last_message_at, ${message.occurredAt}::timestamp)
      WHERE id = ${chatId}`;
    for (const part of saved) {
      await appendDeviceEvent(tx, target.deviceId, "message.sent", {
        messageId: part.id,
        chatId,
        chatJid: null,
        messageType: part.type,
        origin: "phone",
      });
    }
    return "done";
  }

  /**
   * The send of Pingo's that an echo is, locked: the oldest of the chat that
   * still has the id of Meta's send, or none because Meta did not answer yet,
   * with the same content, sent up to `ECHO_WINDOW_MS` from the echo. The
   * oldest first, so two equal texts sent in a row get one echo each. An echo
   * of several files is no send of Pingo's, which sends one at a time.
   */
  private async claimSend(
    tx: Tx,
    chatId: string,
    message: InstagramMessage,
  ): Promise<{
    id: string;
    type: InstagramMessagePart["type"];
    isPending: boolean;
  } | null> {
    const [echoed] = message.parts;
    if (!echoed || message.parts.length !== 1) return null;
    const at = message.occurredAt.getTime();
    const candidates = await tx.$queryRaw<
      {
        id: string;
        content: string;
        content_type: InstagramMessagePart["type"];
        wa_message_id: string | null;
      }[]
    >`
      SELECT m.id, m.content, m.content_type, m.wa_message_id FROM message m
      WHERE m.chat_id = ${chatId}
        AND m.type = 'OUTBOUND'
        AND m.source IN ('dashboard', 'api', 'mcp')
        AND ${notACarrier("m")}
        AND m.deleted_at IS NULL
        AND (m.wa_message_id LIKE ${`${SEND_ID_PREFIX}%`}
          OR (m.wa_message_id IS NULL AND m.status = 'PENDING'))
        AND m.occurred_at BETWEEN ${new Date(at - ECHO_WINDOW_MS)}
          AND ${new Date(at + ECHO_WINDOW_MS)}
      ORDER BY m.occurred_at, m.created_at, m.id
      FOR UPDATE OF m`;
    const sent = candidates.find((row) =>
      sameContent(row.content, echoed.content),
    );
    return sent
      ? {
          id: sent.id,
          type: sent.content_type,
          isPending: sent.wa_message_id === null,
        }
      : null;
  }

  /** The rows that were new. `phone` makes them ours. The chat is locked, and
   *  `created_at` is written here: see `core/database/stored-at.ts`. */
  private async insertParts(
    tx: Tx,
    { accountId, deviceId }: InstagramTarget,
    chatId: string,
    message: InstagramMessage,
    source: "phone" | null,
  ): Promise<{ id: string; type: InstagramMessagePart["type"] }[]> {
    const saved: { id: string; type: InstagramMessagePart["type"] }[] = [];
    for (const part of message.parts) {
      const raw = part.mediaUrl ? JSON.stringify({ url: part.mediaUrl }) : null;
      const [row] = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO message
          (id, account_id, device_id, chat_id, type, content_type, content, raw,
           has_media, wa_message_id, reply_to_message_id, source, status,
           delivered_at, occurred_at, created_at)
        VALUES
          (${randomUUID()}, ${accountId}, ${deviceId}, ${chatId},
           ${source === null ? "INBOUND" : "OUTBOUND"}::message_direction,
           ${part.type}::message_content_type, ${JSON.stringify(part.content)},
           ${raw}, ${raw !== null}, ${part.mid},
           (SELECT id FROM message
            WHERE chat_id = ${chatId} AND wa_message_id = ${message.replyToMid}),
           ${source}::message_source,
           ${source === null ? null : "DELIVERY_ACK"}::message_status,
           ${source === null ? null : part.occurredAt}::timestamp,
           ${part.occurredAt}, clock_timestamp())
        ON CONFLICT (chat_id, wa_message_id) DO NOTHING
        RETURNING id`;
      if (!row) continue;
      saved.push({ id: row.id, type: part.type });
      await recordChatActivity(tx, {
        chatId,
        direction: source === null ? "INBOUND" : "OUTBOUND",
        contentType: part.type,
        waMessageId: part.mid,
        occurredAt: part.occurredAt,
      });
    }
    return saved;
  }
}

/** An echo is the message that Pingo sent when it says the same. */
function sameContent(stored: string, echoed: StoredContent): boolean {
  const ours = parseJson<StoredContent>(stored);
  if (!ours) return false;
  if (ours.text !== undefined || echoed.text !== undefined) {
    return ours.text === echoed.text;
  }
  return ours.media !== undefined && echoed.media !== undefined;
}
