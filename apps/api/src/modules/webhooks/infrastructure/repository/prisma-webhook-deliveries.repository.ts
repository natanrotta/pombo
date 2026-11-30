import { inject, injectable } from "tsyringe";
import type { DeviceWebhooks } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { deleteInBatches } from "@core/database/delete-in-batches";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import type { webhook_delivery as PrismaDelivery } from "@generated/prisma/client";
import { WebhookDelivery } from "@modules/webhooks/domain/entity/webhook-delivery.entity";
import type { WebhookEvent } from "@modules/webhooks/domain/entity/webhook-event";
import type {
  FanOut,
  IWebhookDeliveriesRepository,
} from "@modules/webhooks/domain/repository/webhook-deliveries-repository.interface";
import type { DeliveryWork } from "@modules/webhooks/domain/value-object/webhook-queues";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";

const toWork = (row: { device_id: string; hook: string }): DeliveryWork => ({
  deviceId: row.device_id,
  hook: row.hook as keyof DeviceWebhooks,
});

@injectable()
export class PrismaWebhookDeliveriesRepository implements IWebhookDeliveriesRepository {
  constructor(
    @inject(DI_TOKENS.ContentCipher)
    private readonly cipher: IContentCipher,
  ) {}

  private toEntity(row: PrismaDelivery): WebhookDelivery {
    const opened = this.cipher.open(row.device_id, row.payload_encrypted);
    return new WebhookDelivery({
      id: row.id,
      deviceId: row.device_id,
      hook: row.hook as keyof DeviceWebhooks,
      eventType: row.event_type,
      event: opened === null ? null : (JSON.parse(opened) as WebhookEvent),
      attempts: row.attempts,
      lastStatusCode: row.last_status_code,
      lastError: row.last_error,
      createdAt: row.created_at,
    });
  }

  async listDead(
    accountId: string,
    deviceId: string,
    limit: number,
  ): Promise<WebhookDelivery[]> {
    try {
      const rows = await prisma.webhook_delivery.findMany({
        where: {
          device_id: deviceId,
          status: "DEAD",
          device: { account_id: accountId },
        },
        orderBy: { created_at: "desc" },
        take: limit,
      });
      return rows.map((row) => this.toEntity(row));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async resend(
    accountId: string,
    deviceId: string,
    id: string,
  ): Promise<DeliveryWork | null> {
    try {
      const [row] = await prisma.webhook_delivery.updateManyAndReturn({
        where: {
          id,
          device_id: deviceId,
          status: "DEAD",
          device: { account_id: accountId },
        },
        data: { status: "PENDING", attempts: 0, next_attempt_at: new Date() },
        select: { device_id: true, hook: true },
      });
      return row ? toWork(row) : null;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findStream(
    deviceId: string,
  ): Promise<{ relayedSeq: number; lastSeq: number } | null> {
    try {
      const row = await prisma.device_event_stream.findUnique({
        where: { device_id: deviceId },
      });
      return row && { relayedSeq: row.relayed_seq, lastSeq: row.last_seq };
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async claimPendingStreams(
    before: Date,
    now: Date,
    limit: number,
  ): Promise<string[]> {
    try {
      // SKIP LOCKED: whoever is writing an event will announce it.
      const rows = await prisma.$queryRaw<{ device_id: string }[]>`
        UPDATE device_event_stream SET relayed_at = ${now}
        WHERE device_id IN (
          SELECT device_id FROM device_event_stream
          WHERE relayed_seq < last_seq AND relayed_at < ${before}
          ORDER BY relayed_at
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED)
        RETURNING device_id`;
      return rows.map((row) => row.device_id);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async fanOut(batch: FanOut): Promise<boolean> {
    try {
      return await prisma.$transaction(async (tx) => {
        const { count } = await tx.device_event_stream.updateMany({
          where: { device_id: batch.deviceId, relayed_seq: batch.fromSeq },
          data: { relayed_seq: batch.toSeq, relayed_at: new Date() },
        });
        if (count === 0) return false;

        if (batch.deliveries.length > 0) {
          await tx.webhook_delivery.createMany({
            data: batch.deliveries.map(({ hook, event, notBefore }) => ({
              device_id: batch.deviceId,
              event_seq: event.seq,
              event_type: event.type,
              hook,
              payload_encrypted: this.cipher.seal(
                batch.deviceId,
                JSON.stringify(event),
              ),
              next_attempt_at: notBefore,
            })),
          });
        }
        if (batch.cancelDisconnectsBefore !== null) {
          await tx.webhook_delivery.deleteMany({
            where: {
              device_id: batch.deviceId,
              event_type: "device.disconnected",
              event_seq: { lt: batch.cancelDisconnectsBefore },
              status: "PENDING",
              // Not attempted yet. Once it was, the receiver may know about it.
              attempts: 0,
              next_attempt_at: { gt: new Date() },
            },
          });
        }
        return true;
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async claimNext(
    { deviceId, hook }: DeliveryWork,
    leaseUntil: Date,
  ): Promise<WebhookDelivery | null> {
    try {
      // Only the oldest one, even while it waits for its next attempt: that is
      // what keeps the order. Who comes second waits for the row, and then finds
      // it leased. Times are parameters, never now(): the columns hold UTC, and
      // now() would be converted to the time zone of the database session.
      const now = new Date();
      const [claimed] = await prisma.$queryRaw<{ id: string }[]>`
        UPDATE webhook_delivery SET
          attempts = attempts + 1,
          next_attempt_at = ${leaseUntil},
          updated_at = ${now}
        WHERE id = (
            SELECT id FROM webhook_delivery
            WHERE device_id = ${deviceId} AND hook = ${hook}
              AND status = 'PENDING'
            ORDER BY event_seq
            LIMIT 1)
          AND status = 'PENDING'
          AND next_attempt_at <= ${now}
        RETURNING id`;
      if (!claimed) return null;
      const row = await prisma.webhook_delivery.findUnique({
        where: { id: claimed.id },
      });
      return row && this.toEntity(row);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async nextAttemptAt({ deviceId, hook }: DeliveryWork): Promise<Date | null> {
    try {
      const row = await prisma.webhook_delivery.findFirst({
        where: { device_id: deviceId, hook, status: "PENDING" },
        orderBy: { event_seq: "asc" },
        select: { next_attempt_at: true },
      });
      return row?.next_attempt_at ?? null;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async listOverdue(before: Date, limit: number): Promise<DeliveryWork[]> {
    try {
      const rows = await prisma.$queryRaw<
        { device_id: string; hook: string }[]
      >`
        SELECT device_id, hook FROM (
          SELECT DISTINCT ON (device_id, hook) device_id, hook, next_attempt_at
          FROM webhook_delivery
          WHERE status = 'PENDING'
          ORDER BY device_id, hook, event_seq) oldest
        WHERE next_attempt_at < ${before}
        ORDER BY next_attempt_at
        LIMIT ${limit}`;
      return rows.map(toWork);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async markDelivered(id: string, statusCode: number): Promise<void> {
    try {
      await prisma.webhook_delivery.updateMany({
        where: { id },
        data: {
          status: "DELIVERED",
          last_status_code: statusCode,
          last_error: null,
        },
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async markFailed(
    id: string,
    failure: { statusCode: number | null; error: string; retryAt: Date | null },
  ): Promise<void> {
    try {
      await prisma.webhook_delivery.updateMany({
        where: { id },
        data: {
          last_status_code: failure.statusCode,
          last_error: failure.error,
          ...(failure.retryAt
            ? { next_attempt_at: failure.retryAt }
            : { status: "DEAD" }),
        },
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async purge(before: Date): Promise<number> {
    try {
      return await deleteInBatches((limit) =>
        prisma.webhook_delivery.deleteMany({
          where: { created_at: { lt: before } },
          limit,
        }),
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }
}
