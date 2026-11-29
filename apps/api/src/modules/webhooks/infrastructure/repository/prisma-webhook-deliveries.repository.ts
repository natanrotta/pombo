import { inject, injectable } from "tsyringe";
import type { DeviceWebhooks } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import type { webhook_delivery as PrismaDelivery } from "@generated/prisma/client";
import { WebhookDelivery } from "@modules/webhooks/domain/entity/webhook-delivery.entity";
import type { WebhookEvent } from "@modules/webhooks/domain/entity/webhook-event";
import type {
  FanOut,
  IWebhookDeliveriesRepository,
  PendingStream,
} from "@modules/webhooks/domain/repository/webhook-deliveries-repository.interface";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";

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
  ): Promise<boolean> {
    try {
      const { count } = await prisma.webhook_delivery.updateMany({
        where: {
          id,
          device_id: deviceId,
          status: "DEAD",
          device: { account_id: accountId },
        },
        data: { status: "PENDING", attempts: 0, next_attempt_at: new Date() },
      });
      return count === 1;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findPendingStreams(limit: number): Promise<PendingStream[]> {
    try {
      const rows = await prisma.device_event_stream.findMany({
        where: {
          relayed_seq: { lt: prisma.device_event_stream.fields.last_seq },
        },
        select: { device_id: true, relayed_seq: true },
        // They take turns, and a failure also counts as one: many streams, or
        // some that always fail, cannot keep the others waiting.
        orderBy: { relayed_at: "asc" },
        take: limit,
      });
      return rows.map((row) => ({
        deviceId: row.device_id,
        relayedSeq: row.relayed_seq,
      }));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async postponeStream(deviceId: string): Promise<void> {
    try {
      await prisma.device_event_stream.updateMany({
        where: { device_id: deviceId },
        data: { relayed_at: new Date() },
      });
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

  async claimDue(limit: number, leaseUntil: Date): Promise<WebhookDelivery[]> {
    try {
      // The oldest pending delivery of each (device, hook) is the only
      // candidate, even while it waits for its next attempt: that is what keeps
      // the order. SKIP LOCKED lets several processes share the work.
      // Times are parameters, never now(): the columns hold UTC, and now() would
      // be converted to the time zone of the database session.
      const now = new Date();
      const claimed = await prisma.$queryRaw<{ id: string }[]>`
        UPDATE webhook_delivery SET
          attempts = attempts + 1,
          next_attempt_at = ${leaseUntil},
          updated_at = ${now}
        WHERE id IN (
          SELECT d.id FROM webhook_delivery d
          WHERE d.status = 'PENDING'
            AND d.next_attempt_at <= ${now}
            AND NOT EXISTS (
              SELECT 1 FROM webhook_delivery earlier
              WHERE earlier.device_id = d.device_id
                AND earlier.hook = d.hook
                AND earlier.status = 'PENDING'
                AND earlier.event_seq < d.event_seq)
          ORDER BY d.next_attempt_at
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED)
        RETURNING id`;
      if (claimed.length === 0) return [];
      const rows = await prisma.webhook_delivery.findMany({
        where: { id: { in: claimed.map((row) => row.id) } },
      });
      return rows.map((row) => this.toEntity(row));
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
      const { count } = await prisma.webhook_delivery.deleteMany({
        where: { created_at: { lt: before } },
      });
      return count;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }
}
