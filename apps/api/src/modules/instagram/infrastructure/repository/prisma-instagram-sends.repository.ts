import { randomUUID } from "node:crypto";
import { injectable } from "tsyringe";
import type { StoredMessageType } from "@pingo/shared-types";
import { appendDeviceEvent } from "@core/database/append-device-event";
import { recordChatActivity } from "@core/database/chat-activity";
import { prisma } from "@core/database/prisma/prisma-client";
import { storedAt } from "@core/database/stored-at";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import {
  carrierStatus,
  REACTION_CARRIER_TYPE,
  shownType,
} from "@core/database/reaction-carrier";
import {
  reactionContent,
  tellReactionChange,
} from "@core/database/save-message-reaction";
import { isKeyInUse, KeyInUseError } from "@core/database/send-key";
import type { Prisma } from "@generated/prisma/client";
import { statusesBefore } from "@modules/conversations/domain/value-object/status-order";
import {
  readMessageError,
  toMessageError,
} from "@modules/conversations/domain/value-object/message-error";
import type { InstagramOutgoing } from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import type {
  BeginInstagramSend,
  IInstagramSendsRepository,
  InstagramSend,
  InstagramSendError,
  InstagramSentMessage,
  StoredInstagramSend,
} from "@modules/instagram/domain/repository/instagram-sends-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { parseJson } from "@shared/util/parse-json";
import {
  closeWindow,
  lockChat,
  lockChatOf,
} from "./instagram-chat.transaction";

/** How Instagram shows the one reaction it has. */
const HEART = "❤️";

/** A send of an Instagram device: no message that came, none that was typed
 *  on the app, and none of another channel. */
const SENT = {
  type: "OUTBOUND",
  idempotency_key: { not: null },
  chat: { type: "INSTAGRAM" },
} as const satisfies Prisma.messageWhereInput;

@injectable()
export class PrismaInstagramSendsRepository implements IInstagramSendsRepository {
  async findById(
    accountId: string,
    id: string,
  ): Promise<InstagramSentMessage | null> {
    return this.findOne({ id, account_id: accountId });
  }

  async findByIdempotencyKey(
    deviceId: string,
    idempotencyKey: string,
  ): Promise<InstagramSentMessage | null> {
    return this.findOne({
      device_id: deviceId,
      idempotency_key: idempotencyKey,
    });
  }

  async findSent(
    accountId: string,
    deviceId: string,
    id: string,
  ): Promise<StoredInstagramSend | null> {
    try {
      const row = await prisma.message.findFirst({
        where: {
          id,
          account_id: accountId,
          device_id: deviceId,
          type: "OUTBOUND",
          deleted_at: null,
          chat: { type: "INSTAGRAM" },
        },
      });
      if (!row) return null;
      return {
        id: row.id,
        chatId: row.chat_id,
        status: row.status ?? "PENDING",
        contentType: row.content_type as StoredMessageType | "reaction",
        outgoing:
          row.outgoing === null
            ? null
            : parseJson<InstagramOutgoing>(row.outgoing),
        content: parseJson(row.content) ?? {},
        media:
          row.media_key === null
            ? null
            : {
                key: row.media_key,
                mimeType: row.media_mime_type ?? "application/octet-stream",
                sizeBytes: row.media_size ?? 0,
              },
        replyToMessageId: row.reply_to_message_id,
      };
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async begin(data: BeginInstagramSend): Promise<{
    message: InstagramSentMessage;
    isNew: boolean;
    to: string | null;
  }> {
    const { accountId, deviceId, chatId, idempotencyKey, now } = data;
    const id = randomUUID();
    const isReaction = data.contentType === REACTION_CARRIER_TYPE;
    let to: string | null = null;
    try {
      to = await prisma.$transaction(async (tx) => {
        if (!(await lockChat(tx, deviceId, chatId))) {
          throw new NotFoundError(
            "Chat not found",
            undefined,
            ErrorCodes.CHAT_NOT_FOUND,
          );
        }
        const used = await tx.message.count({
          where: { device_id: deviceId, idempotency_key: idempotencyKey },
        });
        if (used > 0) throw new KeyInUseError();
        await tx.message.create({
          data: {
            id,
            account_id: accountId,
            device_id: deviceId,
            chat_id: chatId,
            type: "OUTBOUND",
            content_type: data.contentType,
            // A reaction row says what its target will show once Meta takes it.
            ...(data.outgoing.kind === "reaction"
              ? {
                  content: reactionContent(data.outgoing.react ? HEART : ""),
                  target_wa_message_id: data.outgoing.mid,
                }
              : { content: JSON.stringify(data.content) }),
            outgoing: JSON.stringify(data.outgoing),
            idempotency_key: idempotencyKey,
            request_hash: data.requestHash,
            // Only an upload's file is kept: the message has its copy.
            has_media: data.media !== null,
            ...(data.media && {
              media_status: "STORED",
              media_key: data.media.key,
              media_mime_type: data.media.mimeType,
              media_size: data.media.sizeBytes,
            }),
            source: data.source,
            sent_by_user_id: data.sentByUserId,
            reply_to_message_id: data.replyToMessageId,
            status: "PENDING",
            occurred_at: now,
            // The chat is locked by now.
            created_at: await storedAt(tx),
          },
        });
        // A reaction is no message of the chat: the chat neither moves nor
        // shows it. It shows on its target once Meta takes it.
        if (!isReaction) {
          await tx.$executeRaw`
            UPDATE chat
            SET last_message_at = GREATEST(last_message_at, ${now}::timestamp)
            WHERE id = ${chatId}`;
          await recordChatActivity(tx, {
            chatId,
            direction: "OUTBOUND",
            contentType: data.contentType,
            waMessageId: null,
            occurredAt: now,
          });
        }
        const chat = await tx.chat.findUniqueOrThrow({
          where: { id: chatId },
          select: { igsid: true },
        });
        return chat.igsid;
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
    { id, deviceId, outgoing }: InstagramSend,
    mid: string | null,
  ): Promise<void> {
    try {
      await prisma.$transaction(async (tx) => {
        const chatId = await lockChatOf(tx, deviceId, id);
        if (!chatId) return;
        const now = new Date();
        if (outgoing.kind === "reaction") {
          // Meta has it: from now on the target shows it, as ours. One that
          // failed meanwhile stays failed, and shows nothing.
          await tellReactionChange(
            tx,
            {
              deviceId,
              chatId,
              chatJid: null,
              targetWaMessageId: outgoing.mid,
              fromMe: true,
              sender: null,
              senderName: null,
            },
            async () => {
              await tx.message.updateMany({
                where: { id, status: "PENDING" },
                data: { status: "SERVER_ACK" },
              });
            },
          );
          return;
        }
        const before = await tx.message.findUniqueOrThrow({
          where: { id },
          select: { wa_message_id: true },
        });
        // Its echo came first and settled it, with the id every later call of
        // Meta's names: that one stays, and it was already told.
        if (before.wa_message_id !== null) return;
        if (mid !== null) await this.dropEchoOf(tx, chatId, id, mid);
        // Instagram never says "delivered", only "seen": Meta accepting it
        // is as far as it goes before that. Never back from a receipt that
        // came first.
        await tx.message.updateMany({
          where: { id, status: "PENDING" },
          data: { status: "DELIVERY_ACK", delivered_at: now },
        });
        const message = await tx.message.update({
          where: { id },
          data: { ...(mid !== null && { wa_message_id: mid }) },
        });
        await appendDeviceEvent(tx, deviceId, "message.sent", {
          messageId: id,
          chatId,
          chatJid: null,
          messageType: shownType(message.content_type),
          origin: "pingo",
          outboxId: id,
        });
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async fail(
    { id, deviceId }: Pick<InstagramSend, "id" | "deviceId">,
    error: InstagramSendError,
    now: Date,
  ): Promise<void> {
    try {
      await prisma.$transaction(async (tx) => {
        const chatId = await lockChatOf(tx, deviceId, id);
        if (!chatId) return;
        // Only one that nothing settled yet.
        const [row] = await tx.message.updateManyAndReturn({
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
        if (!row) return;
        // Only when it was Meta who said so.
        if (error.reason === "reply_window_closed" && error.code !== null) {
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

  /**
   * The echo of this send came before Meta's answer, with the same id, and
   * nothing said it was this send (it said something else, or came long
   * before): it was stored as typed on the app. The send takes its place, and
   * keeps how far that row got. The chat is locked.
   */
  private async dropEchoOf(
    tx: Prisma.TransactionClient,
    chatId: string,
    id: string,
    mid: string,
  ): Promise<void> {
    const echo = await tx.message.findFirst({
      where: {
        chat_id: chatId,
        wa_message_id: mid,
        id: { not: id },
        type: "OUTBOUND",
        source: "phone",
      },
      select: { id: true, status: true, delivered_at: true, read_at: true },
    });
    if (!echo) return;
    await tx.message.delete({ where: { id: echo.id } });
    if (!echo.status) return;
    await tx.message.updateMany({
      where: { id, status: { in: statusesBefore(echo.status) } },
      data: {
        status: echo.status,
        delivered_at: echo.delivered_at,
        read_at: echo.read_at,
      },
    });
  }

  private async findOne(
    where: Prisma.messageWhereInput,
  ): Promise<InstagramSentMessage | null> {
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
        isReaction: row.content_type === REACTION_CARRIER_TYPE,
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
