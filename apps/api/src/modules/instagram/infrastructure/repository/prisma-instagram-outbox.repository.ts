import { randomUUID } from "node:crypto";
import { injectable } from "tsyringe";
import {
  MESSAGE_ERROR_REASONS,
  type MessageErrorDTO,
  type MessageStatus,
  metaErrorRule,
} from "@pingo/shared-types";
import { appendDeviceEvent } from "@core/database/append-device-event";
import { deleteInBatches } from "@core/database/delete-in-batches";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { toMessageStatus } from "@core/database/prisma/message-status";
import type { Prisma } from "@generated/prisma/client";
import type { InstagramOutgoing } from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import type {
  ClaimedInstagramMessage,
  EnqueueInstagramData,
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
  lockChatOf,
} from "./instagram-chat.transaction";

type Tx = Prisma.TransactionClient;

const BATCH = 500;
/** These are waiting, or being sent. */
const OPEN: MessageStatus[] = ["PENDING", "SENDING"];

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
            content_type: data.outgoing.image ? "image" : "text",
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
            (id, device_id, chat_id, idempotency_key, request_hash,
             send_after, expires_at, created_at, updated_at)
          VALUES
            (${id}, ${deviceId}, ${chatId}, ${idempotencyKey},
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
        await this.setUncertain(tx, row.id, chat.device_id);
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
      await tx.message.update({
        where: { id: row.id },
        data: { status: "SENDING" },
      });
      const { raw } = await tx.message.findUniqueOrThrow({
        where: { id: row.id },
        select: { raw: true },
      });
      return {
        id: row.id,
        deviceId: chat.device_id,
        chatId,
        outgoing: raw === null ? null : parseJson<InstagramOutgoing>(raw),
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
    mid: string,
  ): Promise<void> {
    try {
      await prisma.$transaction(async (tx) => {
        const chatId = await lockChatOf(tx, deviceId, id);
        if (!chatId) return;
        // Its echo settles an uncertain one too, with the same id.
        const { count } = await tx.instagram_outbox.updateMany({
          where: { id, status: { in: ["SENDING", "UNCERTAIN"] } },
          data: { status: "SERVER_ACK", lease_until: null },
        });
        const row = await tx.message.update({
          where: { id },
          data: {
            wa_message_id: mid,
            ...(count > 0 && { status: "SERVER_ACK" }),
          },
        });
        await appendDeviceEvent(tx, deviceId, "message.sent", {
          messageId: id,
          chatId,
          chatJid: null,
          messageType: row.content_type,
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
      await this.change(id, ["SENDING"], async (tx) => {
        await tx.instagram_outbox.update({
          where: { id },
          data: { status: "PENDING", send_after: at, lease_until: null },
        });
        await tx.message.update({ where: { id }, data: { status: "PENDING" } });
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
      await this.change(id, OPEN, async (tx, chatId) => {
        await tx.instagram_outbox.update({
          where: { id },
          data: { status: "FAILED", lease_until: null },
        });
        await tx.message.update({
          where: { id },
          data: {
            status: "FAILED",
            failed_at: now,
            error_code: error.code,
            error_reason: error.reason,
            error_details: error.details,
          },
        });
        // Only when it was Meta who said so.
        if (error.reason === "reply_window_closed" && error.code !== null) {
          await closeWindow(tx, chatId, now);
        }
        await appendDeviceEvent(tx, deviceId, "message.status", {
          outboxId: id,
          status: "FAILED",
          reason: error.reason,
          error: toSendErrorDTO(error),
        });
      });
    } catch (cause) {
      throw mapPrismaError(cause);
    }
  }

  async markUncertain(id: string, deviceId: string): Promise<void> {
    try {
      await this.change(id, ["SENDING"], (tx) =>
        this.setUncertain(tx, id, deviceId),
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
    id: string,
    deviceId: string,
  ): Promise<void> {
    await tx.instagram_outbox.update({
      where: { id },
      data: { status: "UNCERTAIN", lease_until: null },
    });
    await tx.message.update({ where: { id }, data: { status: "UNCERTAIN" } });
    await appendDeviceEvent(tx, deviceId, "message.status", {
      outboxId: id,
      status: "UNCERTAIN",
    });
  }

  /** Runs `work` only if the message is still in one of these states. */
  private async change(
    id: string,
    from: MessageStatus[],
    work: (tx: Tx, chatId: string) => Promise<void>,
  ): Promise<void> {
    await prisma.$transaction(async (tx) => {
      const row = await tx.instagram_outbox.findUnique({
        where: { id },
        select: { device_id: true },
      });
      const chatId = row && (await lockChatOf(tx, row.device_id, id));
      if (!chatId) return;
      // Read again, now that nobody else can change it.
      const current = await tx.instagram_outbox.findFirst({
        where: { id, status: { in: from } },
        select: { id: true },
      });
      if (current) await work(tx, chatId);
    });
  }

  private async findOne(
    where: Prisma.instagram_outboxWhereInput,
  ): Promise<InstagramOutboxMessage | null> {
    try {
      const row = await prisma.instagram_outbox.findFirst({ where });
      if (!row) return null;
      const message = await prisma.message.findUnique({
        where: { id: row.id },
        select: { error_code: true, error_reason: true, error_details: true },
      });
      const reason = MESSAGE_ERROR_REASONS.find(
        (known) => known === message?.error_reason,
      );
      return {
        id: row.id,
        deviceId: row.device_id,
        chatId: row.chat_id,
        requestHash: row.request_hash,
        status: toMessageStatus(row.status),
        error:
          row.status === "FAILED"
            ? toSendErrorDTO({
                code: message?.error_code ?? null,
                reason: reason ?? "unknown_error",
                details: message?.error_details ?? null,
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

/** The one whose turn it is. The others wait for it. */
function findOldest(db: Tx, chatId: string) {
  return db.instagram_outbox.findFirst({
    where: { chat_id: chatId, status: { in: OPEN } },
    orderBy: [{ created_at: "asc" }, { id: "asc" }],
  });
}
