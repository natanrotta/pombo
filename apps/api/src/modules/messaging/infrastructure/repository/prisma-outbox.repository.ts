import { randomUUID } from "node:crypto";
import { injectable } from "tsyringe";
import { openWhatsAppChat } from "@core/database/open-whatsapp-chat";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { isCarrier } from "@core/database/reaction-carrier";
import { reactionContent } from "@core/database/save-message-reaction";
import { storedAt } from "@core/database/stored-at";
import type { Prisma } from "@generated/prisma/client";
import { OutboxMessage } from "@modules/messaging/domain/entity/outbox-message.entity";
import type {
  EnqueueData,
  EnqueueResult,
  IOutboxRepository,
  QueuedSend,
} from "@modules/messaging/domain/repository/outbox-repository.interface";
import {
  MESSAGE_TYPES,
  type MessageType,
} from "@modules/messaging/domain/value-object/message-type";
import type { QueuedOutgoing } from "@modules/messaging/domain/value-object/outgoing-content";
import { isGroupJid } from "@modules/messaging/domain/value-object/wa-jid";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { parseJson } from "@shared/util/parse-json";

type Tx = Prisma.TransactionClient;

/** What the API queued for a device of a QR code, and nothing else. */
const QUEUED = {
  type: "OUTBOUND",
  idempotency_key: { not: null },
  chat: { type: "WHATSAPP" },
} satisfies Prisma.messageWhereInput;

const withChat = { chat: { select: { jid: true } } } as const;

type Row = Prisma.messageGetPayload<{ include: typeof withChat }>;

@injectable()
export class PrismaOutboxRepository implements IOutboxRepository {
  private toEntity(row: Row): OutboxMessage {
    const outgoing =
      row.outgoing === null ? null : parseJson<QueuedOutgoing>(row.outgoing);
    const { type = null, ...content } = outgoing ?? {};
    return new OutboxMessage({
      id: row.id,
      deviceId: row.device_id,
      chatId: row.chat_id,
      idempotencyKey: row.idempotency_key ?? "",
      requestHash: row.request_hash ?? "",
      // `phone` is never queued (`QUEUED` asks for a key).
      source: row.source === "phone" || !row.source ? "api" : row.source,
      toJid: row.chat.jid ?? "",
      type: MESSAGE_TYPES.find((known) => known === type) ?? typeOf(row),
      content: outgoing ? content : null,
      isFirstContact: row.is_first_contact,
      status: row.status ?? "PENDING",
      failureReason: row.error_reason,
      expiresAt: row.expires_at ?? row.created_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  async findById(accountId: string, id: string): Promise<OutboxMessage | null> {
    try {
      const row = await prisma.message.findFirst({
        where: { ...QUEUED, id, account_id: accountId },
        include: withChat,
      });
      return row ? this.toEntity(row) : null;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findQueued(
    accountId: string,
    deviceId: string,
    id: string,
  ): Promise<QueuedSend | null> {
    try {
      const row = await prisma.message.findFirst({
        where: { ...QUEUED, id, account_id: accountId, device_id: deviceId },
        include: withChat,
      });
      if (!row) return null;
      return {
        message: this.toEntity(row),
        stored: {
          type: row.content_type as QueuedSend["stored"]["type"],
          content: parseJson(row.content) ?? {},
        },
        replyToMessageId: row.reply_to_message_id,
        media:
          row.media_key === null
            ? null
            : {
                key: row.media_key,
                mimeType: row.media_mime_type ?? "application/octet-stream",
                sizeBytes: row.media_size ?? 0,
              },
      };
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findByIdempotencyKey(
    deviceId: string,
    idempotencyKey: string,
  ): Promise<OutboxMessage | null> {
    try {
      const row = await this.findByKey(prisma, deviceId, idempotencyKey);
      return row ? this.toEntity(row) : null;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async enqueue(data: EnqueueData): Promise<EnqueueResult> {
    try {
      return await prisma.$transaction(async (tx) => {
        // Serializes this device until the commit; other devices are not held.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`outbox:${data.deviceId}`}, 0))`;

        const existing = await this.findByKey(
          tx,
          data.deviceId,
          data.idempotencyKey,
        );
        if (existing) {
          return { kind: "existing", message: this.toEntity(existing) };
        }

        if (data.firstContact) {
          const people = await tx.$queryRaw<{ jid: string | null }[]>`
            SELECT DISTINCT c.jid
            FROM message m JOIN chat c ON c.id = m.chat_id
            WHERE m.device_id = ${data.deviceId}
              AND m.is_first_contact
              AND m.created_at >= ${data.firstContact.since}
              -- Never even attempted: WhatsApp saw nothing.
              AND NOT (m.status = 'FAILED' AND m.wa_message_id IS NULL)`;
          const alreadyCounted = people.some(
            (person) => person.jid === data.toJid,
          );
          if (!alreadyCounted && people.length >= data.firstContact.limit) {
            return { kind: "first-contact-limit" };
          }
        }

        const now = new Date();
        const chat = await this.chatFor(tx, data, now);
        const outgoing: QueuedOutgoing = { type: data.type, ...data.content };
        // A reaction row says what its target will show once WhatsApp takes
        // it, which the connector confirms then (`CompleteReaction`).
        const reaction =
          data.type === "reaction" && "emoji" in data.content
            ? data.content
            : null;
        const target =
          reaction &&
          (await tx.message.findFirst({
            where: { id: reaction.targetMessageId, device_id: data.deviceId },
            select: { id: true, wa_message_id: true },
          }));
        const created = await tx.message.create({
          data: {
            id: randomUUID(),
            account_id: chat.accountId,
            device_id: data.deviceId,
            chat_id: chat.id,
            type: "OUTBOUND",
            content_type: data.stored.type,
            content: reaction
              ? reactionContent(reaction.emoji ?? "")
              : JSON.stringify(data.stored.content),
            ...(target && { target_wa_message_id: target.wa_message_id }),
            outgoing: JSON.stringify(outgoing),
            // Only an upload's file is known before WhatsApp takes the send:
            // the message has its copy already. For any other file, the
            // connector says it when it completes the send (`fillOwn`).
            has_media: Boolean(data.media),
            ...(data.media && {
              media_status: "STORED",
              media_key: data.media.key,
              media_mime_type: data.media.mimeType,
              media_size: data.media.sizeBytes,
            }),
            source: data.source,
            sent_by_user_id: data.sentByUserId,
            reply_to_message_id: target?.id ?? data.replyToMessageId ?? null,
            idempotency_key: data.idempotencyKey,
            request_hash: data.requestHash,
            is_first_contact: data.firstContact !== null,
            status: "PENDING",
            send_after: now,
            expires_at: data.expiresAt,
            occurred_at: now,
            // The chat is locked by now (`chatFor`), unless this only carries
            // a reaction or a delete, which waits for nobody.
            created_at: await storedAt(tx),
          },
          include: withChat,
        });
        return { kind: "created", message: this.toEntity(created) };
      });
    } catch (error) {
      if (error instanceof NotFoundError) throw error;
      throw mapPrismaError(error);
    }
  }

  async openChat({
    deviceId,
    jid,
    phone,
  }: {
    deviceId: string;
    jid: string;
    phone: string | null;
  }): Promise<string | null> {
    try {
      return await prisma.$transaction((tx) =>
        openWhatsAppChat(tx, { deviceId, jid, phone, place: "keep" }),
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  /**
   * The chat is in the inbox now, and not only once the connector sent it: a
   * send that waits for its turn, for the session or that fails still shows
   * where it went, and a deleted chat comes back. What only changes a message
   * (a reaction, a delete for everyone) is in the chat of that message, which
   * neither moves nor comes back for it.
   */
  private async chatFor(
    tx: Tx,
    data: EnqueueData,
    now: Date,
  ): Promise<{ id: string; accountId: string }> {
    const id = isCarrier(data.stored.type)
      ? null
      : await openWhatsAppChat(tx, {
          deviceId: data.deviceId,
          jid: data.toJid,
          phone: data.phone ?? null,
          isGroup: isGroupJid(data.toJid),
          at: now,
          place: "move-up",
        });
    const chat = await tx.chat.findFirst({
      where: {
        device_id: data.deviceId,
        type: "WHATSAPP",
        ...(id === null ? { jid: data.toJid } : { id }),
      },
      select: { id: true, account_id: true },
    });
    if (!chat) {
      throw new NotFoundError(
        "Chat not found",
        undefined,
        ErrorCodes.CHAT_NOT_FOUND,
      );
    }
    return { id: chat.id, accountId: chat.account_id };
  }

  private findByKey(
    db: Tx | typeof prisma,
    deviceId: string,
    idempotencyKey: string,
  ): Promise<Row | null> {
    return db.message.findFirst({
      where: {
        ...QUEUED,
        device_id: deviceId,
        idempotency_key: idempotencyKey,
      },
      include: withChat,
    });
  }
}

/** For a row whose `outgoing` the nightly cleanup already removed. */
const typeOf = ({ content_type }: Row): MessageType => {
  if (content_type === "contact") return "contacts";
  return MESSAGE_TYPES.find((known) => known === content_type) ?? "text";
};
