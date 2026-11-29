import { injectable } from "tsyringe";
import type { ConnectionLogEntryDTO } from "@pingo/shared-types";
import { Device } from "@modules/devices/domain/entity/device.entity";
import {
  IDevicesRepository,
  CreateDeviceData,
  UpdateDeviceSettingsData,
  UpdateDeviceWebhooksData,
} from "@modules/devices/domain/repository/devices-repository.interface";
import { type DeviceStatus } from "@modules/devices/domain/value-object/device-status";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { Prisma } from "@generated/prisma/client";
import { device as PrismaDevice } from "@generated/prisma/client";
import { ConflictError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

@injectable()
export class PrismaDevicesRepository implements IDevicesRepository {
  private toEntity(data: PrismaDevice): Device {
    return new Device({
      id: data.id,
      accountId: data.account_id,
      name: data.name,
      identifier: data.identifier,
      status: data.status as DeviceStatus,
      statusReason: data.status_reason,
      statusCode: data.status_code,
      statusChangedAt: data.status_changed_at,
      resumeAt: data.resume_at,
      phoneLastSeenAt: data.phone_last_seen_at,
      outreachPausedUntil: data.outreach_paused_until,
      requireApproval: data.require_approval,
      webhookSecret: data.webhook_secret,
      sealedReceiveSecret: data.webhook_on_receive_secret,
      sealedWaitingSecret: data.webhook_on_waiting_secret,
      waitingSince: data.waiting_since,
      waiting: {
        maxChats: data.waiting_max_chats,
        maxWaitMinutes: data.waiting_max_wait_minutes,
        messagesPerChat: data.waiting_messages_per_chat,
      },
      webhooks: {
        onConnect: data.webhook_on_connect_url,
        onDisconnect: data.webhook_on_disconnect_url,
        onReceive: data.webhook_on_receive_url,
        onMessageStatus: data.webhook_on_message_status_url,
        onSend: data.webhook_on_send_url,
        onAlert: data.webhook_on_alert_url,
        onWaiting: data.webhook_on_waiting_url,
      },
      lastConnectedAt: data.last_connected_at,
      createdAt: data.created_at,
      updatedAt: data.updated_at,
    });
  }

  private isPrismaCode(error: unknown, code: string): boolean {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === code
    );
  }

  async findById(accountId: string, id: string): Promise<Device | null> {
    try {
      // Scoped by account (R1): a cross-account id resolves to null → the use
      // case raises DEVICE_NOT_FOUND (never 403 — R3).
      const row = await prisma.device.findFirst({
        where: { id, account_id: accountId },
      });
      return row ? this.toEntity(row) : null;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findByName(accountId: string, name: string): Promise<Device | null> {
    try {
      const row = await prisma.device.findFirst({
        where: { name, account_id: accountId },
      });
      return row ? this.toEntity(row) : null;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async list(accountId: string): Promise<Device[]> {
    try {
      const rows = await prisma.device.findMany({
        where: { account_id: accountId },
        orderBy: { created_at: "asc" },
      });
      return rows.map((row) => this.toEntity(row));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findByIdInternal(id: string): Promise<Device | null> {
    try {
      // Internal event handlers (webhook dispatch) only carry the device id —
      // no requesting account to scope against. Never reachable from a request.
      const row = await prisma.device.findUnique({ where: { id } });
      return row ? this.toEntity(row) : null;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async listForAlertsInternal(): Promise<Device[]> {
    try {
      const rows = await prisma.device.findMany({
        where: {
          OR: [
            { identifier: { not: null } },
            // Possible before the number is known.
            { status: { in: ["BANNED", "TEMP_BANNED"] } },
          ],
        },
        orderBy: { created_at: "asc" },
      });
      return rows.map((row) => this.toEntity(row));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async listWaitingInternal(connectedBefore: Date): Promise<Device[]> {
    try {
      const rows = await prisma.device.findMany({
        where: {
          status: "CONNECTED",
          last_connected_at: { lte: connectedBefore },
          webhook_on_waiting_url: { not: null },
          webhook_secret: { not: null },
          waiting_since: { not: null },
        },
      });
      return rows.map((row) => this.toEntity(row));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async countInternal(): Promise<{ total: number; connected: number }> {
    try {
      // `/health` is public: it spans every account, so it may only count.
      const [total, connected] = await Promise.all([
        prisma.device.count(),
        prisma.device.count({ where: { status: "CONNECTED" } }),
      ]);
      return { total, connected };
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async create(data: CreateDeviceData): Promise<Device> {
    try {
      const row = await prisma.device.create({
        data: {
          account_id: data.accountId,
          name: data.name,
          webhook_secret: data.webhookSecret,
        },
      });
      return this.toEntity(row);
    } catch (error) {
      // The DB @@unique(account_id, name) is the real idempotency guard.
      if (this.isPrismaCode(error, "P2002")) {
        throw new ConflictError(
          "A device with this name already exists",
          undefined,
          ErrorCodes.DEVICE_NAME_TAKEN,
        );
      }
      throw mapPrismaError(error);
    }
  }

  async updateWebhooks(
    accountId: string,
    id: string,
    webhooks: UpdateDeviceWebhooksData,
  ): Promise<Device> {
    try {
      // Scoped write (R1) in a SINGLE atomic statement: updateManyAndReturn
      // filters by account_id and returns the updated row in one round-trip —
      // no updateMany→findFirst TOCTOU (a concurrent delete can't surface a
      // false 404). Only the keys the caller supplied are written (undefined =
      // leave unchanged; null clears).
      const update = prisma.device.updateManyAndReturn({
        where: { id, account_id: accountId },
        data: {
          ...(webhooks.onConnect !== undefined && {
            webhook_on_connect_url: webhooks.onConnect,
          }),
          ...(webhooks.onDisconnect !== undefined && {
            webhook_on_disconnect_url: webhooks.onDisconnect,
          }),
          ...(webhooks.onReceive !== undefined && {
            webhook_on_receive_url: webhooks.onReceive,
          }),
          ...(webhooks.onMessageStatus !== undefined && {
            webhook_on_message_status_url: webhooks.onMessageStatus,
          }),
          ...(webhooks.onSend !== undefined && {
            webhook_on_send_url: webhooks.onSend,
          }),
          ...(webhooks.onAlert !== undefined && {
            webhook_on_alert_url: webhooks.onAlert,
          }),
          ...(webhooks.sealedReceiveSecret !== undefined && {
            webhook_on_receive_secret: webhooks.sealedReceiveSecret,
          }),
          ...(webhooks.onWaiting !== undefined && {
            webhook_on_waiting_url: webhooks.onWaiting,
            ...(webhooks.onWaiting === null && { waiting_since: null }),
          }),
          ...(webhooks.sealedWaitingSecret !== undefined && {
            webhook_on_waiting_secret: webhooks.sealedWaitingSecret,
          }),
          ...(webhooks.waiting?.maxChats !== undefined && {
            waiting_max_chats: webhooks.waiting.maxChats,
          }),
          ...(webhooks.waiting?.maxWaitMinutes !== undefined && {
            waiting_max_wait_minutes: webhooks.waiting.maxWaitMinutes,
          }),
          ...(webhooks.waiting?.messagesPerChat !== undefined && {
            waiting_messages_per_chat: webhooks.waiting.messagesPerChat,
          }),
        },
      });
      const [row] = webhooks.onWaiting
        ? (
            await prisma.$transaction([
              // Only when it had no URL: the form saves it again on every edit,
              // and that must not restart it.
              prisma.device.updateMany({
                where: {
                  id,
                  account_id: accountId,
                  webhook_on_waiting_url: null,
                },
                data: { waiting_since: new Date() },
              }),
              update,
            ])
          )[1]
        : await update;
      if (!row) {
        throw new NotFoundError(
          "Device not found",
          undefined,
          ErrorCodes.DEVICE_NOT_FOUND,
        );
      }
      return this.toEntity(row);
    } catch (error) {
      if (error instanceof NotFoundError) throw error;
      throw mapPrismaError(error);
    }
  }

  async updateSettings(
    accountId: string,
    id: string,
    settings: UpdateDeviceSettingsData,
  ): Promise<Device> {
    try {
      const [row] = await prisma.device.updateManyAndReturn({
        where: { id, account_id: accountId },
        data: { require_approval: settings.requireApproval },
      });
      if (!row) {
        throw new NotFoundError(
          "Device not found",
          undefined,
          ErrorCodes.DEVICE_NOT_FOUND,
        );
      }
      return this.toEntity(row);
    } catch (error) {
      if (error instanceof NotFoundError) throw error;
      throw mapPrismaError(error);
    }
  }

  async listConnectionLog(
    accountId: string,
    id: string,
    limit: number,
  ): Promise<ConnectionLogEntryDTO[]> {
    try {
      const rows = await prisma.device_connection_log.findMany({
        where: { device_id: id, device: { account_id: accountId } },
        orderBy: { created_at: "desc" },
        take: limit,
      });
      return rows.map((row) => ({
        id: row.id,
        status: row.status,
        reason: row.reason,
        code: row.code,
        createdAt: row.created_at.toISOString(),
      }));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async purgeConnectionLog(before: Date): Promise<number> {
    try {
      const { count } = await prisma.device_connection_log.deleteMany({
        where: { created_at: { lt: before } },
      });
      return count;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async delete(accountId: string, id: string): Promise<void> {
    try {
      // Scoped delete (R1): deleteMany with the account filter, then assert a
      // row was actually removed — a cross-account id deletes nothing → 404.
      const result = await prisma.device.deleteMany({
        where: { id, account_id: accountId },
      });
      if (result.count === 0) {
        throw new NotFoundError(
          "Device not found",
          undefined,
          ErrorCodes.DEVICE_NOT_FOUND,
        );
      }
    } catch (error) {
      if (error instanceof NotFoundError) throw error;
      throw mapPrismaError(error);
    }
  }
}
