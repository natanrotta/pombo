import { inject, injectable } from "tsyringe";
import type { QueueSummaryResponseDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { deleteInBatches } from "@core/database/delete-in-batches";
import { prisma } from "@core/database/prisma/prisma-client";
import { appendDeviceEvent } from "@core/database/append-device-event";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import type {
  outbox_message as PrismaOutbox,
  Prisma,
} from "@generated/prisma/client";
import {
  OutboxMessage,
  REJECTED_REASON,
} from "@modules/messaging/domain/entity/outbox-message.entity";
import type {
  EnqueueData,
  EnqueueResult,
  IOutboxRepository,
} from "@modules/messaging/domain/repository/outbox-repository.interface";
import type { MessageStatus } from "@modules/messaging/domain/value-object/message-status";
import type { OutgoingContent } from "@modules/messaging/domain/value-object/outgoing-content";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";

const SETTLED: MessageStatus[] = [
  "UNCERTAIN",
  "SERVER_ACK",
  "DELIVERY_ACK",
  "READ",
  "FAILED",
];

@injectable()
export class PrismaOutboxRepository implements IOutboxRepository {
  constructor(
    @inject(DI_TOKENS.ContentCipher)
    private readonly cipher: IContentCipher,
  ) {}

  private toEntity(row: PrismaOutbox): OutboxMessage {
    const opened = this.cipher.open(row.device_id, row.content_encrypted);
    return new OutboxMessage({
      id: row.id,
      deviceId: row.device_id,
      idempotencyKey: row.idempotency_key,
      requestHash: row.request_hash,
      source: row.source,
      toJid: row.to_jid,
      type: row.type,
      content: opened === null ? null : (JSON.parse(opened) as OutgoingContent),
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

  async summarize(accountId: string): Promise<QueueSummaryResponseDTO> {
    const count = (statuses: MessageStatus[]): Promise<number> =>
      prisma.outbox_message.count({
        where: {
          status: { in: statuses },
          expires_at: { gt: new Date() },
          device: { account_id: accountId },
        },
      });
    try {
      const [pending, held] = await Promise.all([
        count(["PENDING", "SENDING"]),
        count(["HELD"]),
      ]);
      return { pending, held };
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async listForReview(
    accountId: string,
    limit: number,
  ): Promise<OutboxMessage[]> {
    const list = (where: Prisma.outbox_messageWhereInput) =>
      prisma.outbox_message.findMany({
        where: { ...where, device: { account_id: accountId } },
        orderBy: { created_at: "desc" },
        take: limit,
      });
    try {
      // One limit each: a wave of failures must not hide what waits for a
      // decision.
      const lists = await Promise.all([
        list({ status: "HELD", expires_at: { gt: new Date() } }),
        list({ status: "UNCERTAIN" }),
        list({
          status: "FAILED",
          // `not` alone would also drop the rows with no reason.
          OR: [
            { failure_reason: null },
            { failure_reason: { not: REJECTED_REASON } },
          ],
        }),
      ]);
      return lists.flat().map((row) => this.toEntity(row));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async transition(
    accountId: string,
    id: string,
    from: MessageStatus[],
    to: {
      status: MessageStatus;
      failureReason: string | null;
      requeueUntil?: Date;
    },
  ): Promise<boolean> {
    try {
      return await prisma.$transaction(async (tx) => {
        const [moved] = await tx.outbox_message.updateManyAndReturn({
          where: {
            id,
            status: { in: from },
            device: { account_id: accountId },
          },
          data: {
            status: to.status,
            failure_reason: to.failureReason,
            ...(to.requeueUntil
              ? {
                  attempts: 0,
                  send_after: new Date(),
                  expires_at: to.requeueUntil,
                }
              : {}),
          },
          select: { device_id: true },
        });
        if (!moved) return false;
        // An agent whose message was held learns the decision from this.
        await appendDeviceEvent(tx, moved.device_id, "message.status", {
          outboxId: id,
          status: to.status,
          ...(to.failureReason ? { reason: to.failureReason } : {}),
        });
        return true;
      });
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
            content_encrypted: this.cipher.seal(
              data.deviceId,
              JSON.stringify(data.content),
            ),
            is_first_contact: data.firstContact !== null,
            status: data.status,
            expires_at: data.expiresAt,
          },
        });
        return { kind: "created", message: this.toEntity(created) };
      });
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
