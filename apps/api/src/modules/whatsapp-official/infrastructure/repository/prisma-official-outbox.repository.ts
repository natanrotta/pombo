import { randomUUID } from "node:crypto";
import { injectable } from "tsyringe";
import {
  MESSAGE_ERROR_REASONS,
  metaErrorReason,
  type MessageStatus,
} from "@pingo/shared-types";
import { appendDeviceEvent } from "@core/database/append-device-event";
import { deleteInBatches } from "@core/database/delete-in-batches";
import {
  OWN_REACTOR,
  saveMessageReaction,
} from "@core/database/save-message-reaction";
import { prisma } from "@core/database/prisma/prisma-client";
import {
  carrierStatus,
  REACTION_CARRIER_TYPE,
} from "@core/database/reaction-carrier";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import type { Prisma } from "@generated/prisma/client";
import type { StoredMetaError } from "@modules/whatsapp-official/domain/repository/official-inbox-repository.interface";
import type {
  ClaimedMessage,
  EnqueueOfficialData,
  IOfficialOutboxRepository,
  OfficialMessage,
} from "@modules/whatsapp-official/domain/repository/official-outbox-repository.interface";
import {
  type OfficialOutgoing,
  storedTypeOf,
} from "@modules/whatsapp-official/domain/value-object/official-outgoing";
import { ConflictError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { parseJson } from "@shared/util/parse-json";
import {
  closeWindow,
  lockChat,
  lockChatOf,
  resolveChat,
} from "./official-chat.transaction";
import { toErrorDTO } from "./prisma-official-inbox.repository";

type Tx = Prisma.TransactionClient;

const BATCH = 500;
/** These are waiting, or being sent. */
const OPEN: MessageStatus[] = ["PENDING", "SENDING"];

type Row = Prisma.whatsapp_official_outboxGetPayload<object> & {
  message: {
    chat_id: string;
    error_code: number | null;
    error_reason: string | null;
    error_details: string | null;
    updated_at: Date;
  } | null;
};

@injectable()
export class PrismaOfficialOutboxRepository implements IOfficialOutboxRepository {
  async findById(
    accountId: string,
    id: string,
  ): Promise<OfficialMessage | null> {
    return this.findOne({ id, device: { account_id: accountId } });
  }

  async findByIdempotencyKey(
    deviceId: string,
    idempotencyKey: string,
  ): Promise<OfficialMessage | null> {
    return this.findOne({
      device_id: deviceId,
      idempotency_key: idempotencyKey,
    });
  }

  async enqueue(
    data: EnqueueOfficialData,
  ): Promise<{ message: OfficialMessage; isNew: boolean }> {
    const { accountId, deviceId, idempotencyKey, now } = data;
    const id = randomUUID();
    try {
      await prisma.$transaction(async (tx) => {
        const chatId = await this.chatFor(tx, data);
        await tx.message.create({
          data: {
            id,
            account_id: accountId,
            device_id: deviceId,
            chat_id: chatId,
            type: "OUTBOUND",
            content_type: storedTypeOf(data.outgoing.type),
            content: JSON.stringify(data.content),
            // What its row in the queue sends.
            raw: JSON.stringify(data.outgoing),
            has_media: data.hasMedia,
            source: data.source,
            sent_by_user_id: data.sentByUserId,
            reply_to_message_id: data.replyToMessageId,
            template_id: data.templateId,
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
          INSERT INTO whatsapp_official_outbox
            (id, device_id, chat_id, idempotency_key, request_hash,
             send_after, expires_at, created_at, updated_at)
          VALUES
            (${id}, ${deviceId}, ${chatId}, ${idempotencyKey},
             ${data.requestHash}, ${now}, ${data.expiresAt}, ${now}, ${now})
          ON CONFLICT (device_id, idempotency_key) DO NOTHING`;
        // Undoes the message too, and the chat if this created it.
        if (added === 0) throw new KeyInUseError("The key is in use");
        // A reaction is no message of the chat: it does not move it up.
        if (data.outgoing.type !== "reaction") {
          await tx.$executeRaw`
            UPDATE chat
            SET last_message_at = GREATEST(last_message_at, ${now}::timestamp)
            WHERE id = ${chatId}`;
        }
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

  async openChat({
    accountId,
    deviceId,
    phone,
  }: {
    accountId: string;
    deviceId: string;
    phone: string;
  }): Promise<string> {
    try {
      return await prisma.$transaction(async (tx) => {
        const chatId = await resolveChat(
          tx,
          { accountId, deviceId },
          { phone, bsuid: null },
        );
        // Nothing was said: it keeps its place, and one with no message has
        // none (the inbox lists it at its first message).
        await tx.$executeRaw`
          UPDATE chat SET deleted_at = NULL WHERE id = ${chatId}`;
        // A new chat: `chat_live` only hears an update (one that came back).
        await tx.$executeRaw`
          SELECT live_event(${accountId}, 'chat.updated', ${deviceId}, ${chatId}, NULL)`;
        return chatId;
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async claimNext(
    chatId: string,
    now: Date,
    leaseUntil: Date,
  ): Promise<ClaimedMessage | null> {
    try {
      let claimed: ClaimedMessage | null | "settled";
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
  ): Promise<ClaimedMessage | null | "settled"> {
    return prisma.$transaction(async (tx) => {
      const [chat] = await tx.$queryRaw<
        {
          account_id: string;
          device_id: string;
          phone: string | null;
          bsuid: string | null;
          close_window_at: Date | null;
        }[]
      >`
          SELECT account_id, device_id, phone, bsuid, close_window_at
          FROM chat WHERE id = ${chatId} FOR UPDATE`;
      if (!chat) return null;
      // Whoever claims locks the chat, so nobody can take it meanwhile.
      const row = await findOldest(tx, chatId);
      if (row?.status === "SENDING" && row.lease_until! < now) {
        await this.setUncertain(tx, row.id, chat.device_id);
        return "settled";
      }
      if (row?.status !== "PENDING" || row.send_after > now) return null;

      const { attempts } = await tx.whatsapp_official_outbox.update({
        where: { id: row.id },
        data: {
          status: "SENDING",
          attempts: { increment: 1 },
          lease_until: leaseUntil,
        },
      });
      await this.setMessage(tx, row.id, { status: "SENDING" });
      const { raw } = await tx.message.findUniqueOrThrow({
        where: { id: row.id },
        select: { raw: true },
      });
      return {
        id: row.id,
        accountId: chat.account_id,
        deviceId: chat.device_id,
        chatId,
        outgoing: raw === null ? null : parseJson<OfficialOutgoing>(raw),
        attempts,
        expiresAt: row.expires_at,
        windowClosesAt: chat.close_window_at,
        to: { phone: chat.phone, bsuid: chat.bsuid },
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
    { id, accountId, deviceId, outgoing }: ClaimedMessage,
    sent: { waMessageId: string; phone: string | null; bsuid: string | null },
  ): Promise<void> {
    try {
      await prisma.$transaction(async (tx) => {
        const { waMessageId, ...identity } = sent;
        if (identity.phone !== null || identity.bsuid !== null) {
          const message = await tx.message.findUnique({
            where: { id },
            select: { chat: true },
          });
          const known = message?.chat;
          // Meta may know the phone under another form than the one typed. With
          // a BSUID, the chat already knows who it belongs to.
          if (
            known?.bsuid === null &&
            (identity.bsuid !== null || identity.phone !== known.phone)
          ) {
            await resolveChat(tx, { accountId, deviceId }, identity, {
              knownChatId: known.id,
            });
          }
        }
        const chatId = await lockChatOf(tx, deviceId, id);
        if (!chatId) return;
        await tx.whatsapp_official_outbox.updateMany({
          where: { id, status: { in: ["SENDING", "UNCERTAIN"] } },
          data: { status: "SERVER_ACK", lease_until: null },
        });
        const row = await tx.message.update({
          where: { id },
          data: { wa_message_id: waMessageId },
        });
        if (row.status === "SENDING" || row.status === "UNCERTAIN") {
          await this.setMessage(tx, id, { status: "SERVER_ACK" });
        }
        // Meta has it: from now on the target shows it, as one of ours. Its
        // own row is never shown. Meta tells no time, so it is now.
        const reaction =
          outgoing?.type === "reaction" ? outgoing.reaction : null;
        if (reaction) {
          await saveMessageReaction(tx, {
            accountId,
            deviceId,
            chatId,
            chatJid: null,
            targetWaMessageId: reaction.message_id,
            reactor: OWN_REACTOR,
            fromMe: true,
            sender: null,
            senderName: null,
            emoji: reaction.emoji,
            occurredAt: new Date(),
          });
          return;
        }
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
        await tx.whatsapp_official_outbox.update({
          where: { id },
          data: { status: "PENDING", send_after: at, lease_until: null },
        });
        await this.setMessage(tx, id, { status: "PENDING" });
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async fail(
    { id, deviceId }: Pick<ClaimedMessage, "id" | "deviceId" | "chatId">,
    error: StoredMetaError,
    now: Date,
  ): Promise<void> {
    try {
      await this.change(id, OPEN, async (tx, chatId) => {
        await tx.whatsapp_official_outbox.update({
          where: { id },
          data: { status: "FAILED", lease_until: null },
        });
        const { content_type } = await this.setMessage(tx, id, {
          status: "FAILED",
          failed_at: now,
          error_code: error.code,
          error_reason: error.reason,
          error_details: error.details,
        });
        // Only when it was Meta who said so.
        if (error.reason === "window_closed" && error.code !== null) {
          await closeWindow(tx, chatId, now);
        }
        await appendDeviceEvent(tx, deviceId, "message.status", {
          outboxId: id,
          status: "FAILED",
          reason: error.reason,
          error: toErrorDTO(error),
          ...carrierStatus(content_type),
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
      where: Prisma.whatsapp_official_outboxWhereInput,
    ): Promise<{ id: string; device_id: string; chat_id: string }[]> =>
      prisma.whatsapp_official_outbox
        .findMany({
          where,
          select: { id: true, device_id: true, chat_id: true },
          take: BATCH,
        })
        .catch((error: unknown) => {
          throw mapPrismaError(error);
        });

    const interrupted = await find({
      status: "SENDING",
      lease_until: { lt: now },
    });
    for (const row of interrupted) {
      await this.markUncertain(row.id, row.device_id);
    }
    const expired = await find({ status: "PENDING", expires_at: { lt: now } });
    for (const row of expired) {
      await this.fail(
        { id: row.id, deviceId: row.device_id, chatId: row.chat_id },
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
          FROM whatsapp_official_outbox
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
      // The row of a reaction we sent is no message: it goes with its queue
      // row (which goes with it), when that one does.
      const carriers = await deleteInBatches(async (limit) => ({
        count: await prisma.$executeRaw`
          DELETE FROM message WHERE id IN (
            SELECT o.id FROM whatsapp_official_outbox o
            JOIN message m ON m.id = o.id
            WHERE o.created_at < ${before}
              AND o.status <> ALL(${OPEN}::message_status[])
              AND m.type = 'OUTBOUND'
              AND m.content_type = ${REACTION_CARRIER_TYPE}::message_content_type
            LIMIT ${limit})`,
      }));
      const rows = await deleteInBatches((limit) =>
        prisma.whatsapp_official_outbox.deleteMany({
          where: { created_at: { lt: before }, status: { notIn: OPEN } },
          limit,
        }),
      );
      return carriers + rows;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async saveMedia(deviceId: string, mediaId: string, now: Date): Promise<void> {
    const key = { device_id: deviceId, media_id: mediaId };
    try {
      await prisma.whatsapp_official_media.upsert({
        where: { device_id_media_id: key },
        create: { ...key, created_at: now },
        update: { created_at: now },
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async hasMedia(
    deviceId: string,
    mediaId: string,
    since: Date,
  ): Promise<boolean> {
    try {
      const count = await prisma.whatsapp_official_media.count({
        where: {
          device_id: deviceId,
          media_id: mediaId,
          created_at: { gte: since },
        },
      });
      return count > 0;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async purgeMedia(before: Date): Promise<number> {
    try {
      return await deleteInBatches((limit) =>
        prisma.whatsapp_official_media.deleteMany({
          where: { created_at: { lt: before } },
          limit,
        }),
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  /** The chat, locked. */
  private async chatFor(
    tx: Tx,
    { accountId, deviceId, to }: EnqueueOfficialData,
  ): Promise<string> {
    if ("phone" in to) {
      return resolveChat(
        tx,
        { accountId, deviceId },
        { phone: to.phone, bsuid: null },
      );
    }
    if (await lockChat(tx, deviceId, to.chatId)) return to.chatId;
    throw new NotFoundError(
      "Chat not found",
      undefined,
      ErrorCodes.CHAT_NOT_FOUND,
    );
  }

  private async setUncertain(
    tx: Tx,
    id: string,
    deviceId: string,
  ): Promise<void> {
    await tx.whatsapp_official_outbox.update({
      where: { id },
      data: { status: "UNCERTAIN", lease_until: null },
    });
    const { content_type } = await this.setMessage(tx, id, {
      status: "UNCERTAIN",
    });
    await appendDeviceEvent(tx, deviceId, "message.status", {
      outboxId: id,
      status: "UNCERTAIN",
      ...carrierStatus(content_type),
    });
  }

  /** Runs `work` only if the message is still in one of these states. */
  private async change(
    id: string,
    from: MessageStatus[],
    work: (tx: Tx, chatId: string) => Promise<void>,
  ): Promise<void> {
    await prisma.$transaction(async (tx) => {
      const row = await tx.whatsapp_official_outbox.findUnique({
        where: { id },
        select: { device_id: true },
      });
      const chatId = row && (await lockChatOf(tx, row.device_id, id));
      if (!chatId) return;
      // Read again, now that nobody else can change it.
      const current = await tx.whatsapp_official_outbox.findFirst({
        where: { id, status: { in: from } },
        select: { id: true },
      });
      if (current) await work(tx, chatId);
    });
  }

  private setMessage(
    tx: Tx,
    id: string,
    data: Prisma.messageUpdateInput,
  ): Promise<{ content_type: string }> {
    return tx.message.update({
      where: { id },
      data,
      select: { content_type: true },
    });
  }

  private async findOne(
    where: Prisma.whatsapp_official_outboxWhereInput,
  ): Promise<OfficialMessage | null> {
    try {
      const row = await prisma.whatsapp_official_outbox.findFirst({ where });
      if (!row) return null;
      const message = await prisma.message.findUnique({
        where: { id: row.id },
      });
      return this.toEntity({ ...row, message });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  private toEntity({ message, ...row }: Row): OfficialMessage {
    const { error_code: code = null, error_reason = null } = message ?? {};
    const reason =
      MESSAGE_ERROR_REASONS.find((known) => known === error_reason) ??
      metaErrorReason(code);
    return {
      id: row.id,
      deviceId: row.device_id,
      chatId: row.chat_id,
      requestHash: row.request_hash,
      status: row.status,
      error:
        row.status === "FAILED"
          ? toErrorDTO({
              code,
              reason,
              details: message?.error_details ?? null,
            })
          : null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}

/** Only to undo a transaction. It never leaves this file. */
class KeyInUseError extends ConflictError {}

/** The one whose turn it is. The others wait for it. */
function findOldest(db: Tx, chatId: string) {
  return db.whatsapp_official_outbox.findFirst({
    where: { chat_id: chatId, status: { in: OPEN } },
    orderBy: [{ created_at: "asc" }, { id: "asc" }],
  });
}
