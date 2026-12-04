import { randomUUID } from "node:crypto";
import { injectable } from "tsyringe";
import type { StoredMessageType } from "@pingo/shared-types";
import { appendDeviceEvent } from "@core/database/append-device-event";
import { recordChatActivity } from "@core/database/chat-activity";
import { deleteInBatches } from "@core/database/delete-in-batches";
import {
  OWN_REACTOR,
  saveMessageReaction,
} from "@core/database/save-message-reaction";
import { prisma } from "@core/database/prisma/prisma-client";
import { carrierStatus, shownType } from "@core/database/reaction-carrier";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { isKeyInUse, KeyInUseError } from "@core/database/send-key";
import { storedAt } from "@core/database/stored-at";
import type { Prisma } from "@generated/prisma/client";
import {
  readMessageError,
  type StoredMessageError,
  toMessageError,
} from "@modules/conversations/domain/value-object/message-error";
import type { OfficialIdentity } from "@modules/whatsapp-official/domain/repository/official-inbox-repository.interface";
import type {
  BeginOfficialSend,
  IOfficialSendsRepository,
  OfficialMessage,
  OfficialSend,
  SentOfficialMessage,
} from "@modules/whatsapp-official/domain/repository/official-sends-repository.interface";
import {
  type OfficialOutgoing,
  storedTypeOf,
} from "@modules/whatsapp-official/domain/value-object/official-outgoing";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { parseJson } from "@shared/util/parse-json";
import {
  closeWindow,
  lockChat,
  lockChatOf,
  resolveChat,
} from "./official-chat.transaction";

type Tx = Prisma.TransactionClient;

/** A send of an official device: no message that came, and none of another
 *  channel. */
const SENT = {
  type: "OUTBOUND",
  idempotency_key: { not: null },
  chat: { type: "WHATSAPP_OFFICIAL" },
} as const satisfies Prisma.messageWhereInput;

@injectable()
export class PrismaOfficialSendsRepository implements IOfficialSendsRepository {
  async findById(
    accountId: string,
    id: string,
  ): Promise<OfficialMessage | null> {
    return this.findOne({ id, account_id: accountId });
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

  async findSent(
    accountId: string,
    deviceId: string,
    id: string,
  ): Promise<SentOfficialMessage | null> {
    try {
      const row = await prisma.message.findFirst({
        where: {
          id,
          account_id: accountId,
          device_id: deviceId,
          type: "OUTBOUND",
          deleted_at: null,
          chat: { type: "WHATSAPP_OFFICIAL" },
        },
      });
      if (!row) return null;
      return {
        id: row.id,
        chatId: row.chat_id,
        status: row.status ?? "PENDING",
        contentType: row.content_type as StoredMessageType,
        outgoing:
          row.outgoing === null
            ? null
            : parseJson<OfficialOutgoing>(row.outgoing),
        content: parseJson(row.content) ?? {},
        hasMedia: row.has_media,
        mediaUploadId: row.media_upload_id,
        templateId: row.template_id,
        replyToMessageId: row.reply_to_message_id,
      };
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async begin(data: BeginOfficialSend): Promise<{
    message: OfficialMessage;
    isNew: boolean;
    to: OfficialIdentity | null;
  }> {
    const { accountId, deviceId, idempotencyKey, now } = data;
    const id = randomUUID();
    const contentType = storedTypeOf(data.outgoing.type);
    let to: OfficialIdentity | null = null;
    try {
      to = await prisma.$transaction(async (tx) => {
        const chatId = await this.chatFor(tx, data);
        // Undoes the chat too, if this created it.
        const used = await tx.message.count({
          where: { device_id: deviceId, idempotency_key: idempotencyKey },
        });
        if (used > 0) throw new KeyInUseError();
        // The upload may be gone by the time a message is sent again.
        const upload = data.mediaUploadId
          ? await tx.media_upload.findUnique({
              where: { id: data.mediaUploadId },
              select: { id: true },
            })
          : null;
        await tx.message.create({
          data: {
            id,
            account_id: accountId,
            device_id: deviceId,
            chat_id: chatId,
            type: "OUTBOUND",
            content_type: contentType,
            content: JSON.stringify(data.content),
            outgoing: JSON.stringify(data.outgoing),
            idempotency_key: idempotencyKey,
            request_hash: data.requestHash,
            has_media: data.hasMedia,
            media_upload_id: upload?.id ?? null,
            source: data.source,
            sent_by_user_id: data.sentByUserId,
            reply_to_message_id: data.replyToMessageId,
            template_id: data.templateId,
            status: "PENDING",
            occurred_at: now,
            // The chat is locked by now.
            created_at: await storedAt(tx),
          },
        });
        // A reaction is no message of the chat: it does not move it up.
        if (data.outgoing.type !== "reaction") {
          await tx.$executeRaw`
            UPDATE chat
            SET last_message_at = GREATEST(last_message_at, ${now}::timestamp)
            WHERE id = ${chatId}`;
        }
        await recordChatActivity(tx, {
          chatId,
          direction: "OUTBOUND",
          contentType,
          waMessageId: null,
          occurredAt: now,
        });
        return tx.chat.findUniqueOrThrow({
          where: { id: chatId },
          select: { phone: true, bsuid: true },
        });
      });
    } catch (error) {
      if (error instanceof NotFoundError) throw error;
      if (!isKeyInUse(error)) throw mapPrismaError(error);
    }
    const message = await this.findByIdempotencyKey(deviceId, idempotencyKey);
    if (!message) {
      throw new NotFoundError(
        "Message not found",
        undefined,
        ErrorCodes.MESSAGE_NOT_FOUND,
      );
    }
    return { message, isNew: message.id === id, to };
  }

  async complete(
    { id, accountId, deviceId, outgoing }: OfficialSend,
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
        const row = await tx.message.update({
          where: { id },
          data: { wa_message_id: waMessageId },
        });
        // A status that came first already took it further.
        if (row.status === "PENDING") {
          await tx.message.update({
            where: { id },
            data: { status: "SERVER_ACK" },
          });
        }
        // Meta has it: from now on the target shows it, as one of ours. Its
        // own row is never shown. Meta tells no time, so it is now.
        const reaction =
          outgoing.type === "reaction" ? outgoing.reaction : null;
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
          messageType: shownType(row.content_type),
          origin: "pingo",
          outboxId: id,
        });
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async fail(
    { id, deviceId }: Pick<OfficialSend, "id" | "deviceId">,
    error: StoredMessageError,
    now: Date,
  ): Promise<void> {
    try {
      await prisma.$transaction(async (tx) => {
        const chatId = await lockChatOf(tx, deviceId, id);
        if (!chatId) return;
        // Only one that nothing settled yet: a status may have come first.
        const failed = await tx.message.updateManyAndReturn({
          where: { id, status: "PENDING" },
          data: {
            status: "FAILED",
            failed_at: now,
            error_code: error.code,
            error_reason: error.reason,
            error_details: error.details,
          },
          select: { content_type: true },
        });
        const [row] = failed;
        if (!row) return;
        // Only when it was Meta who said so.
        if (error.reason === "window_closed" && error.code !== null) {
          await closeWindow(tx, chatId, now);
        }
        await appendDeviceEvent(tx, deviceId, "message.status", {
          outboxId: id,
          status: "FAILED",
          reason: error.reason,
          error: toMessageError(error),
          ...carrierStatus(row.content_type),
        });
      });
    } catch (cause) {
      throw mapPrismaError(cause);
    }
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
    { accountId, deviceId, to }: BeginOfficialSend,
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

  private async findOne(
    where: Prisma.messageWhereInput,
  ): Promise<OfficialMessage | null> {
    try {
      const row = await prisma.message.findFirst({
        where: { ...SENT, ...where },
      });
      if (!row) return null;
      const status = row.status ?? "PENDING";
      return {
        id: row.id,
        deviceId: row.device_id,
        chatId: row.chat_id,
        requestHash: row.request_hash ?? "",
        status,
        error: status === "FAILED" ? readMessageError(row) : null,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    } catch (error) {
      throw mapPrismaError(error);
    }
  }
}
