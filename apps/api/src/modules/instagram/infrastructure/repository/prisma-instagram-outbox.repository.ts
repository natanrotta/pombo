import { randomUUID } from "node:crypto";
import { injectable } from "tsyringe";
import {
  MESSAGE_ERROR_REASONS,
  type MessageErrorDTO,
  type MessageStatus,
  metaErrorRule,
} from "@pingo/shared-types";
import { appendDeviceEvent } from "@core/database/append-device-event";
import {
  OWN_REACTOR,
  saveMessageReaction,
} from "@core/database/save-message-reaction";
import { deleteInBatches } from "@core/database/delete-in-batches";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import type { Prisma } from "@generated/prisma/client";
import { statusesBefore } from "@modules/conversations/domain/value-object/status-order";
import type {
  InstagramOutgoing,
  InstagramReactionOutgoing,
} from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import type {
  ClaimedInstagramMessage,
  EnqueueInstagramData,
  EnqueueInstagramReactionData,
  IInstagramOutboxRepository,
  InstagramOutboxMessage,
  InstagramSendError,
} from "@modules/instagram/domain/repository/instagram-outbox-repository.interface";
import { ConflictError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { parseJson } from "@shared/util/parse-json";
import {
  closeWindow,
  lockChat,
  lockFoundChat,
} from "./instagram-chat.transaction";

type Tx = Prisma.TransactionClient;

const BATCH = 500;
/** These are waiting, or being sent. */
const OPEN: MessageStatus[] = ["PENDING", "SENDING"];

/** How Instagram shows the one reaction it has. */
const HEART = "❤️";

/** What `message.status` adds for a row with no message. */
const reactionStatus = (isReaction: boolean) =>
  isReaction ? { messageType: "reaction" as const } : {};

const toSendErrorDTO = ({
  code,
  reason,
  details,
}: InstagramSendError): MessageErrorDTO => ({
  reason,
  code,
  details,
  action:
    reason === "expired" || reason === "unreadable"
      ? null
      : (metaErrorRule(reason).action ?? null),
});

@injectable()
export class PrismaInstagramOutboxRepository implements IInstagramOutboxRepository {
  async findById(
    accountId: string,
    id: string,
  ): Promise<InstagramOutboxMessage | null> {
    return this.findOne({ id, device: { account_id: accountId } });
  }

  async findByIdempotencyKey(
    deviceId: string,
    idempotencyKey: string,
  ): Promise<InstagramOutboxMessage | null> {
    return this.findOne({
      device_id: deviceId,
      idempotency_key: idempotencyKey,
    });
  }

  async enqueue(
    data: EnqueueInstagramData,
  ): Promise<{ message: InstagramOutboxMessage; isNew: boolean }> {
    const { accountId, deviceId, chatId, idempotencyKey, now } = data;
    const id = randomUUID();
    try {
      await prisma.$transaction(async (tx) => {
        if (!(await lockChat(tx, deviceId, chatId))) {
          throw new NotFoundError(
            "Chat not found",
            undefined,
            ErrorCodes.CHAT_NOT_FOUND,
          );
        }
        await tx.message.create({
          data: {
            id,
            account_id: accountId,
            device_id: deviceId,
            chat_id: chatId,
            type: "OUTBOUND",
            content_type: data.contentType,
            content: JSON.stringify(data.content),
            // What its row in the queue sends.
            raw: JSON.stringify(data.outgoing),
            // Only an upload's file is kept: it is copied from the upload.
            has_media: Boolean(data.mediaUploadId),
            source: data.source,
            sent_by_user_id: data.sentByUserId,
            reply_to_message_id: data.replyToMessageId,
            status: "PENDING",
            occurred_at: now,
          },
        });
        // The trigger made its file's row, in this same transaction.
        if (data.mediaUploadId) {
          await tx.$executeRaw`
            UPDATE message_media SET upload_id = ${data.mediaUploadId}
            WHERE message_id = ${id}`;
        }
        const added = await tx.$executeRaw`
          INSERT INTO instagram_outbox
            (id, message_id, device_id, chat_id, idempotency_key, request_hash,
             send_after, expires_at, created_at, updated_at)
          VALUES
            (${id}, ${id}, ${deviceId}, ${chatId}, ${idempotencyKey},
             ${data.requestHash}, ${now}, ${data.expiresAt}, ${now}, ${now})
          ON CONFLICT (device_id, idempotency_key) DO NOTHING`;
        // Undoes the message too.
        if (added === 0) throw new KeyInUseError("The key is in use");
        await tx.$executeRaw`
          UPDATE chat
          SET last_message_at = GREATEST(last_message_at, ${now}::timestamp)
          WHERE id = ${chatId}`;
      });
    } catch (error) {
      if (error instanceof NotFoundError) throw error;
      if (!(error instanceof KeyInUseError)) throw mapPrismaError(error);
    }
    const message = await this.findByIdempotencyKey(deviceId, idempotencyKey);
    if (!message) {
      throw new NotFoundError(
        "Message not found",
        undefined,
        ErrorCodes.MESSAGE_NOT_FOUND,
      );
    }
    return { message, isNew: message.id === id };
  }

  async enqueueReaction(
    data: EnqueueInstagramReactionData,
  ): Promise<{ message: InstagramOutboxMessage; isNew: boolean }> {
    const { deviceId, chatId, idempotencyKey, now } = data;
    const id = randomUUID();
    try {
      await prisma.$transaction(async (tx) => {
        if (!(await lockChat(tx, deviceId, chatId))) {
          throw new NotFoundError(
            "Chat not found",
            undefined,
            ErrorCodes.CHAT_NOT_FOUND,
          );
        }
        // No message, and the chat does not move: the reaction shows on its
        // target once Meta takes it.
        await tx.$executeRaw`
          INSERT INTO instagram_outbox
            (id, reaction, device_id, chat_id, idempotency_key, request_hash,
             send_after, expires_at, created_at, updated_at)
          VALUES
            (${id}, ${JSON.stringify(data.reaction)}, ${deviceId}, ${chatId},
             ${idempotencyKey}, ${data.requestHash}, ${now}, ${data.expiresAt},
             ${now}, ${now})
          ON CONFLICT (device_id, idempotency_key) DO NOTHING`;
      });
    } catch (error) {
      if (error instanceof NotFoundError) throw error;
      throw mapPrismaError(error);
    }
    const message = await this.findByIdempotencyKey(deviceId, idempotencyKey);
    if (!message) {
      throw new NotFoundError(
        "Message not found",
        undefined,
        ErrorCodes.MESSAGE_NOT_FOUND,
      );
    }
    return { message, isNew: message.id === id };
  }

  async claimNext(
    chatId: string,
    now: Date,
    leaseUntil: Date,
  ): Promise<ClaimedInstagramMessage | null> {
    try {
      let claimed: ClaimedInstagramMessage | null | "settled";
      do {
        claimed = await this.claimOrSettle(chatId, now, leaseUntil);
      } while (claimed === "settled");
      return claimed;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  /** `settled`: the worker of the oldest one had stopped. It held the others,
   *  and is not open any more. */
  private claimOrSettle(
    chatId: string,
    now: Date,
    leaseUntil: Date,
  ): Promise<ClaimedInstagramMessage | null | "settled"> {
    return prisma.$transaction(async (tx) => {
      const [chat] = await tx.$queryRaw<
        {
          device_id: string;
          igsid: string | null;
          close_window_at: Date | null;
        }[]
      >`
        SELECT device_id, igsid, close_window_at
        FROM chat WHERE id = ${chatId} FOR UPDATE`;
      if (!chat?.igsid) return null;
      // Whoever claims locks the chat, so nobody can take it meanwhile.
      const row = await findOldest(tx, chatId);
      if (row?.status === "SENDING" && row.lease_until! < now) {
        await this.setUncertain(
          tx,
          { id: row.id, messageId: row.message_id },
          chat.device_id,
        );
        return "settled";
      }
      if (row?.status !== "PENDING" || row.send_after > now) return null;

      const { attempts } = await tx.instagram_outbox.update({
        where: { id: row.id },
        data: {
          status: "SENDING",
          attempts: { increment: 1 },
          lease_until: leaseUntil,
        },
      });
      let stored = row.reaction;
      if (row.message_id !== null) {
        const message = await tx.message.update({
          where: { id: row.message_id },
          data: { status: "SENDING" },
          select: { raw: true },
        });
        stored = message.raw;
      }
      return {
        id: row.id,
        deviceId: chat.device_id,
        chatId,
        outgoing: stored === null ? null : parseJson<InstagramOutgoing>(stored),
        attempts,
        expiresAt: row.expires_at,
        windowClosesAt: chat.close_window_at,
        to: chat.igsid,
      };
    });
  }

  async nextAttemptAt(chatId: string): Promise<Date | null> {
    try {
      const row = await findOldest(prisma, chatId);
      if (!row) return null;
      return row.status === "PENDING" ? row.send_after : row.lease_until;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async complete(
    { id, deviceId }: ClaimedInstagramMessage,
    mid: string | null,
  ): Promise<void> {
    try {
      await prisma.$transaction(async (tx) => {
        const chatId = await lockChatOfRow(tx, deviceId, id);
        if (!chatId) return;
        // Its echo settles an uncertain one too, with the same id.
        const { count } = await tx.instagram_outbox.updateMany({
          where: { id, status: { in: ["SENDING", "UNCERTAIN"] } },
          data: { status: "SERVER_ACK", lease_until: null },
        });
        const row = await tx.instagram_outbox.findUniqueOrThrow({
          where: { id },
          select: {
            message_id: true,
            reaction: true,
            chat: { select: { account_id: true } },
          },
        });
        if (row.message_id === null) {
          // Already settled (a repeated result, or it failed meanwhile): an
          // older reaction must not overwrite what came after it.
          if (count === 0) return;
          const reaction =
            row.reaction === null
              ? null
              : parseJson<InstagramReactionOutgoing>(row.reaction);
          if (!reaction) return;
          // Meta has it: from now on the target shows it, as ours. Meta tells
          // no time, so it is now.
          await saveMessageReaction(tx, {
            accountId: row.chat.account_id,
            deviceId,
            chatId,
            chatJid: null,
            targetWaMessageId: reaction.mid,
            reactor: OWN_REACTOR,
            fromMe: true,
            sender: null,
            senderName: null,
            emoji: reaction.react ? HEART : "",
            occurredAt: new Date(),
          });
          return;
        }
        if (count > 0) {
          // Instagram never says "delivered", only "seen": Meta accepting it
          // is as far as it goes before that. Never back from a receipt that
          // came first (an uncertain send that the person already saw).
          await tx.message.updateMany({
            where: {
              id: row.message_id,
              OR: [
                { status: null },
                { status: { in: statusesBefore("DELIVERY_ACK") } },
              ],
            },
            data: { status: "DELIVERY_ACK", delivered_at: new Date() },
          });
        }
        const message = await tx.message.update({
          where: { id: row.message_id },
          data: { ...(mid !== null && { wa_message_id: mid }) },
        });
        await appendDeviceEvent(tx, deviceId, "message.sent", {
          messageId: id,
          chatId,
          chatJid: null,
          messageType: message.content_type,
          origin: "pingo",
          outboxId: id,
        });
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async reschedule(id: string, at: Date): Promise<void> {
    try {
      await this.change(id, ["SENDING"], async (tx, _chatId, messageId) => {
        await tx.instagram_outbox.update({
          where: { id },
          data: { status: "PENDING", send_after: at, lease_until: null },
        });
        if (messageId === null) return;
        await tx.message.update({
          where: { id: messageId },
          data: { status: "PENDING" },
        });
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async fail(
    { id, deviceId }: Pick<ClaimedInstagramMessage, "id" | "deviceId">,
    error: InstagramSendError,
    now: Date,
  ): Promise<void> {
    try {
      await this.change(id, OPEN, async (tx, chatId, messageId) => {
        const why = {
          error_code: error.code,
          error_reason: error.reason,
          error_details: error.details,
        };
        await tx.instagram_outbox.update({
          where: { id },
          data: { status: "FAILED", lease_until: null, ...why },
        });
        if (messageId !== null) {
          await tx.message.update({
            where: { id: messageId },
            data: { status: "FAILED", failed_at: now, ...why },
          });
        }
        // Only when it was Meta who said so.
        if (error.reason === "reply_window_closed" && error.code !== null) {
          await closeWindow(tx, chatId, now);
        }
        await appendDeviceEvent(tx, deviceId, "message.status", {
          outboxId: id,
          status: "FAILED",
          reason: error.reason,
          error: toSendErrorDTO(error),
          ...reactionStatus(messageId === null),
        });
      });
    } catch (cause) {
      throw mapPrismaError(cause);
    }
  }

  async markUncertain(id: string, deviceId: string): Promise<void> {
    try {
      await this.change(id, ["SENDING"], (tx, _chatId, messageId) =>
        this.setUncertain(tx, { id, messageId }, deviceId),
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async settleStale(now: Date): Promise<void> {
    const find = (
      where: Prisma.instagram_outboxWhereInput,
    ): Promise<{ id: string; device_id: string }[]> =>
      prisma.instagram_outbox
        .findMany({ where, select: { id: true, device_id: true }, take: BATCH })
        .catch((error: unknown) => {
          throw mapPrismaError(error);
        });
    for (const row of await find({
      status: "SENDING",
      lease_until: { lt: now },
    })) {
      await this.markUncertain(row.id, row.device_id);
    }
    for (const row of await find({
      status: "PENDING",
      expires_at: { lt: now },
    })) {
      await this.fail(
        { id: row.id, deviceId: row.device_id },
        { code: null, reason: "expired", details: null },
        now,
      );
    }
  }

  async listOverdue(before: Date, limit: number): Promise<string[]> {
    try {
      const rows = await prisma.$queryRaw<{ chat_id: string }[]>`
        SELECT chat_id FROM (
          SELECT DISTINCT ON (chat_id) chat_id, status, send_after
          FROM instagram_outbox
          WHERE status IN ('PENDING', 'SENDING')
          ORDER BY chat_id, created_at, id) oldest
        WHERE status = 'PENDING' AND send_after < ${before}
        ORDER BY send_after
        LIMIT ${limit}`;
      return rows.map((row) => row.chat_id);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async purge(before: Date): Promise<number> {
    try {
      return await deleteInBatches((limit) =>
        prisma.instagram_outbox.deleteMany({
          where: { created_at: { lt: before }, status: { notIn: OPEN } },
          limit,
        }),
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  private async setUncertain(
    tx: Tx,
    { id, messageId }: { id: string; messageId: string | null },
    deviceId: string,
  ): Promise<void> {
    await tx.instagram_outbox.update({
      where: { id },
      data: { status: "UNCERTAIN", lease_until: null },
    });
    if (messageId !== null) {
      await tx.message.update({
        where: { id: messageId },
        data: { status: "UNCERTAIN" },
      });
    }
    await appendDeviceEvent(tx, deviceId, "message.status", {
      outboxId: id,
      status: "UNCERTAIN",
      ...reactionStatus(messageId === null),
    });
  }

  /** Runs `work` only if the row is still in one of these states.
   *  `messageId` is null for a reaction. */
  private async change(
    id: string,
    from: MessageStatus[],
    work: (tx: Tx, chatId: string, messageId: string | null) => Promise<void>,
  ): Promise<void> {
    await prisma.$transaction(async (tx) => {
      const row = await tx.instagram_outbox.findUnique({
        where: { id },
        select: { device_id: true },
      });
      const chatId = row && (await lockChatOfRow(tx, row.device_id, id));
      if (!chatId) return;
      // Read again, now that nobody else can change it.
      const current = await tx.instagram_outbox.findFirst({
        where: { id, status: { in: from } },
        select: { message_id: true },
      });
      if (current) await work(tx, chatId, current.message_id);
    });
  }

  private async findOne(
    where: Prisma.instagram_outboxWhereInput,
  ): Promise<InstagramOutboxMessage | null> {
    try {
      const row = await prisma.instagram_outbox.findFirst({ where });
      if (!row) return null;
      const reason = MESSAGE_ERROR_REASONS.find(
        (known) => known === row.error_reason,
      );
      return {
        id: row.id,
        deviceId: row.device_id,
        chatId: row.chat_id,
        isReaction: row.message_id === null,
        requestHash: row.request_hash,
        status: row.status,
        error:
          row.status === "FAILED"
            ? toSendErrorDTO({
                code: row.error_code,
                reason: reason ?? "unknown_error",
                details: row.error_details,
              })
            : null,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    } catch (error) {
      throw mapPrismaError(error);
    }
  }
}

/** Only to undo a transaction. It never leaves this file. */
class KeyInUseError extends ConflictError {}

/** Locks the chat of a row of the queue and returns it. Null when the row is
 *  gone. A merge moves the row with its chat. */
function lockChatOfRow(
  tx: Tx,
  deviceId: string,
  id: string,
): Promise<string | null> {
  return lockFoundChat(tx, deviceId, async () => {
    const [row] = await tx.$queryRaw<{ chat_id: string }[]>`
      SELECT chat_id FROM instagram_outbox WHERE id = ${id}`;
    return row?.chat_id ?? null;
  });
}

/** The one whose turn it is. The others wait for it. */
function findOldest(db: Tx, chatId: string) {
  return db.instagram_outbox.findFirst({
    where: { chat_id: chatId, status: { in: OPEN } },
    orderBy: [{ created_at: "asc" }, { id: "asc" }],
  });
}
