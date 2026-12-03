import { injectable } from "tsyringe";
import { deleteInBatches } from "@core/database/delete-in-batches";
import { openWhatsAppChat } from "@core/database/open-whatsapp-chat";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import type { outbox_message as PrismaOutbox } from "@generated/prisma/client";
import { OutboxMessage } from "@modules/messaging/domain/entity/outbox-message.entity";
import type {
  EnqueueData,
  EnqueueResult,
  IOutboxRepository,
} from "@modules/messaging/domain/repository/outbox-repository.interface";
import type { MessageStatus } from "@modules/messaging/domain/value-object/message-status";
import type { OutgoingContent } from "@modules/messaging/domain/value-object/outgoing-content";
import { isGroupJid } from "@modules/messaging/domain/value-object/wa-jid";
import { parseJson } from "@shared/util/parse-json";

/** They change a message; they are none. */
const NOT_A_MESSAGE = new Set(["reaction", "revoke"]);

const SETTLED: MessageStatus[] = [
  "UNCERTAIN",
  "SERVER_ACK",
  "DELIVERY_ACK",
  "READ",
  "FAILED",
];

@injectable()
export class PrismaOutboxRepository implements IOutboxRepository {
  private toEntity(row: PrismaOutbox): OutboxMessage {
    return new OutboxMessage({
      id: row.id,
      deviceId: row.device_id,
      idempotencyKey: row.idempotency_key,
      requestHash: row.request_hash,
      source: row.source,
      toJid: row.to_jid,
      type: row.type,
      content: parseJson<OutgoingContent>(row.content),
      isFirstContact: row.is_first_contact,
      status: row.status,
      failureReason: row.failure_reason,
      expiresAt: row.expires_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  async findById(accountId: string, id: string): Promise<OutboxMessage | null> {
    try {
      const row = await prisma.outbox_message.findFirst({
        where: { id, device: { account_id: accountId } },
      });
      return row ? this.toEntity(row) : null;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findStored(
    accountId: string,
    id: string,
  ): Promise<{ messageId: string; chatId: string } | null> {
    try {
      const rows = await prisma.$queryRaw<{ id: string; chat_id: string }[]>`
        SELECT m.id, m.chat_id
        FROM outbox_message o
        JOIN device d ON d.id = o.device_id AND d.account_id = ${accountId}
        JOIN message m
          ON m.device_id = o.device_id AND m.wa_message_id = o.wa_message_id
        WHERE o.id = ${id} AND o.wa_message_id IS NOT NULL
        LIMIT 1`;
      const row = rows[0];
      return row ? { messageId: row.id, chatId: row.chat_id } : null;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findByIdempotencyKey(
    deviceId: string,
    idempotencyKey: string,
  ): Promise<OutboxMessage | null> {
    try {
      const row = await prisma.outbox_message.findUnique({
        where: {
          device_id_idempotency_key: {
            device_id: deviceId,
            idempotency_key: idempotencyKey,
          },
        },
      });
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

        const existing = await tx.outbox_message.findUnique({
          where: {
            device_id_idempotency_key: {
              device_id: data.deviceId,
              idempotency_key: data.idempotencyKey,
            },
          },
        });
        if (existing) {
          return { kind: "existing", message: this.toEntity(existing) };
        }

        if (data.firstContact) {
          const people = await tx.outbox_message.findMany({
            where: {
              device_id: data.deviceId,
              is_first_contact: true,
              created_at: { gte: data.firstContact.since },
              // Never even attempted: WhatsApp saw nothing.
              NOT: { status: "FAILED", wa_message_id: null },
            },
            distinct: ["to_jid"],
            select: { to_jid: true },
          });
          const alreadyCounted = people.some(
            (person) => person.to_jid === data.toJid,
          );
          if (!alreadyCounted && people.length >= data.firstContact.limit) {
            return { kind: "first-contact-limit" };
          }
        }

        const created = await tx.outbox_message.create({
          data: {
            device_id: data.deviceId,
            idempotency_key: data.idempotencyKey,
            request_hash: data.requestHash,
            source: data.source,
            sent_by_user_id: data.sentByUserId,
            to_jid: data.toJid,
            type: data.type,
            content: JSON.stringify(data.content),
            media_upload_id: data.mediaUploadId ?? null,
            is_first_contact: data.firstContact !== null,
            expires_at: data.expiresAt,
          },
        });
        // The chat is in the inbox now, and not only once the connector sent
        // it: a send that waits for its turn, for the session or that fails
        // still shows where it went. A group gets its row from the connector,
        // with its name; its new message brings it back if it was deleted.
        if (!NOT_A_MESSAGE.has(data.type) && !isGroupJid(data.toJid)) {
          await openWhatsAppChat(tx, {
            deviceId: data.deviceId,
            jid: data.toJid,
            phone: data.phone ?? null,
            at: created.created_at,
            place: "move-up",
          });
        }
        return { kind: "created", message: this.toEntity(created) };
      });
    } catch (error) {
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

  async purge(before: Date): Promise<number> {
    try {
      return await deleteInBatches((limit) =>
        prisma.outbox_message.deleteMany({
          where: { created_at: { lt: before }, status: { in: SETTLED } },
          limit,
        }),
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }
}
