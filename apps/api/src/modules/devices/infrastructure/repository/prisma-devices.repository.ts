import { injectable } from "tsyringe";
import {
  type ConnectionLogEntryDTO,
  DEVICE_WEBHOOK_HOOKS,
  type DeviceType,
} from "@pingo/shared-types";
import {
  type BaseDeviceProps,
  Device,
  type DeviceWebhooks,
} from "@modules/devices/domain/entity/device.entity";
import { InstagramDevice } from "@modules/devices/domain/entity/instagram-device.entity";
import {
  type AnyDevice,
  OfficialDevice,
} from "@modules/devices/domain/entity/official-device.entity";
import {
  IDevicesRepository,
  CreateDeviceData,
  UpdateDeviceWebhooksData,
} from "@modules/devices/domain/repository/devices-repository.interface";
import { type DeviceStatus } from "@modules/devices/domain/value-object/device-status";
import type { DeviceRef } from "@modules/devices/domain/value-object/device-ref";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { Prisma } from "@generated/prisma/client";
import { ConflictError, InternalError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

const WITH_DETAILS = {
  whatsapp: true,
  official: { include: { official_account: true } },
  instagram: {
    omit: { token_encrypted: true },
  },
  webhooks: true,
} as const satisfies Prisma.deviceInclude;

type DeviceRow = Prisma.deviceGetPayload<{ include: typeof WITH_DETAILS }>;

const notFound = (): NotFoundError =>
  new NotFoundError("Device not found", undefined, ErrorCodes.DEVICE_NOT_FOUND);

const nameTaken = (): ConflictError =>
  new ConflictError(
    "A device with this name already exists",
    undefined,
    ErrorCodes.DEVICE_NAME_TAKEN,
  );

@injectable()
export class PrismaDevicesRepository implements IDevicesRepository {
  private toBase(data: DeviceRow): BaseDeviceProps {
    const hooks = new Map(data.webhooks.map((hook) => [hook.hook, hook]));
    return {
      id: data.id,
      accountId: data.account_id,
      name: data.name,
      webhookSecret: data.signing_secret,
      webhooks: Object.fromEntries(
        DEVICE_WEBHOOK_HOOKS.map((hook) => [
          hook,
          hooks.get(hook)?.url ?? null,
        ]),
      ) as unknown as DeviceWebhooks,
      sealedReceiveSecret: hooks.get("onReceive")?.secret_encrypted ?? null,
      sealedWaitingSecret: hooks.get("onWaiting")?.secret_encrypted ?? null,
      waiting: {
        maxChats: data.waiting_max_chats,
        maxWaitMinutes: data.waiting_max_wait_minutes,
        messagesPerChat: data.waiting_messages_per_chat,
      },
      waitingSince: hooks.get("onWaiting")?.enabled_at ?? null,
      profile: {
        avatarKey: data.avatar_key,
        avatarUploadedAt: data.avatar_uploaded_at,
        name: data.profile_name,
        about: data.profile_about,
        requestedAt: data.profile_requested_at,
        checkedAt: data.profile_checked_at,
      },
      createdAt: data.created_at,
      updatedAt: data.updated_at,
    };
  }

  private toDevice(data: DeviceRow): Device {
    const { whatsapp: session } = data;
    if (!session) {
      throw new InternalError(`Device ${data.id} has no details`);
    }
    return new Device({
      ...this.toBase(data),
      identifier: data.identifier,
      status: session.status as DeviceStatus,
      statusReason: session.status_reason,
      statusCode: session.status_code,
      statusChangedAt: session.status_changed_at,
      resumeAt: session.resume_at,
      phoneLastSeenAt: session.phone_last_seen_at,
      outreachPausedUntil: session.outreach_paused_until,
      lastConnectedAt: session.last_connected_at,
      syncHistory: session.sync_history,
    });
  }

  private toOfficial(data: DeviceRow): OfficialDevice {
    const { official } = data;
    if (!official) {
      throw new InternalError(`Device ${data.id} has no details`);
    }
    return new OfficialDevice({
      ...this.toBase(data),
      identifier: data.identifier ?? "",
      officialAccountId: official.official_account_id,
      wabaId: official.official_account.waba_id,
      phoneNumberId: official.phone_number_id,
      displayPhoneNumber: official.display_phone_number,
      verifiedName: official.verified_name,
      qualityRating: official.quality_rating,
      status: official.status,
      statusReason: official.status_reason,
      statusChangedAt: official.status_changed_at,
      tokenExpiresAt: official.official_account.token_expires_at,
      firstWebhookAt: official.first_webhook_at,
    });
  }

  private toInstagram(data: DeviceRow): InstagramDevice {
    const { instagram } = data;
    if (!instagram) {
      throw new InternalError(`Device ${data.id} has no details`);
    }
    return new InstagramDevice({
      ...this.toBase(data),
      instagramId: instagram.instagram_id,
      username: instagram.username,
      api: instagram.api,
      status: instagram.status,
      statusReason: instagram.status_reason,
      statusChangedAt: instagram.status_changed_at,
      tokenExpiresAt: instagram.token_expires_at,
      firstWebhookAt: instagram.first_webhook_at,
    });
  }

  private toEntity(data: DeviceRow): AnyDevice {
    switch (data.type) {
      case "WHATSAPP":
        return this.toDevice(data);
      case "WHATSAPP_OFFICIAL":
        return this.toOfficial(data);
      case "INSTAGRAM":
        return this.toInstagram(data);
    }
  }

  private isPrismaCode(error: unknown, code: string): boolean {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === code
    );
  }

  async findById(accountId: string, id: string): Promise<Device | null> {
    const device = await this.findAny(accountId, id);
    if (device && device.type !== "WHATSAPP") throw this.wrongType();
    return device;
  }

  async findOfficial(
    accountId: string,
    id: string,
  ): Promise<OfficialDevice | null> {
    const device = await this.findAny(accountId, id);
    if (device && device.type !== "WHATSAPP_OFFICIAL") throw this.wrongType();
    return device;
  }

  async findInstagram(
    accountId: string,
    id: string,
  ): Promise<InstagramDevice | null> {
    const device = await this.findAny(accountId, id);
    if (device && device.type !== "INSTAGRAM") throw this.wrongType();
    return device;
  }

  async findOfType(
    accountId: string,
    id: string,
    type: DeviceType,
  ): Promise<AnyDevice | null> {
    const device = await this.findAny(accountId, id);
    if (device && device.type !== type) throw this.wrongType();
    return device;
  }

  async findAny(accountId: string, id: string): Promise<AnyDevice | null> {
    // Scoped by account (R1): a cross-account id resolves to null → the use
    // case raises DEVICE_NOT_FOUND (never 403 — R3).
    return this.findOne({ id, account_id: accountId });
  }

  async findRef(accountId: string, id: string): Promise<DeviceRef | null> {
    const row = await prisma.device
      .findFirst({
        where: { id, account_id: accountId },
        select: { id: true, account_id: true, type: true },
      })
      .catch((error: unknown) => {
        throw mapPrismaError(error);
      });
    return row && { id: row.id, accountId: row.account_id, type: row.type };
  }

  async findByName(accountId: string, name: string): Promise<AnyDevice | null> {
    return this.findOne({ name, account_id: accountId });
  }

  async list(accountId: string): Promise<AnyDevice[]> {
    const rows = await this.findMany({ account_id: accountId });
    return rows.map((row) => this.toEntity(row));
  }

  async findByIdInternal(id: string): Promise<AnyDevice | null> {
    // Internal event handlers (webhook dispatch) only carry the device id —
    // no requesting account to scope against. Never reachable from a request.
    return this.findOne({ id });
  }

  async listForAlertsInternal(): Promise<AnyDevice[]> {
    const rows = await this.findMany({
      OR: [
        // Every official one has its number from the start.
        { identifier: { not: null } },
        { type: "INSTAGRAM" },
        // Possible before the number is known.
        { whatsapp: { status: { in: ["BANNED", "TEMP_BANNED"] } } },
      ],
    });
    return rows.map((row) => this.toEntity(row));
  }

  async listWaitingInternal(connectedBefore: Date): Promise<AnyDevice[]> {
    const rows = await this.findMany({
      OR: [
        {
          whatsapp: {
            status: "CONNECTED",
            last_connected_at: { lte: connectedBefore },
          },
        },
        { official: { status: "ACTIVE" } },
        { instagram: { status: "ACTIVE" } },
      ],
      webhooks: {
        some: {
          hook: "onWaiting",
          url: { not: null },
          enabled_at: { not: null },
        },
      },
    });
    return rows.map((row) => this.toEntity(row));
  }

  async countInternal(): Promise<{ total: number; connected: number }> {
    try {
      // `/health` is public: it spans every account, so it may only count.
      const [total, connected] = await Promise.all([
        prisma.device_whatsapp.count(),
        prisma.device_whatsapp.count({ where: { status: "CONNECTED" } }),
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
          type: "WHATSAPP",
          name: data.name,
          // The connector only sees a device that has this row.
          whatsapp: { create: { sync_history: data.syncHistory } },
          signing_secret: data.webhookSecret,
        },
        include: WITH_DETAILS,
      });
      return this.toDevice(row);
    } catch (error) {
      // The DB @@unique(account_id, name) is the real idempotency guard.
      if (this.isPrismaCode(error, "P2002")) throw nameTaken();
      throw mapPrismaError(error);
    }
  }

  async updateWebhooks(
    accountId: string,
    id: string,
    webhooks: UpdateDeviceWebhooksData,
  ): Promise<AnyDevice> {
    const { waiting, sealedReceiveSecret, sealedWaitingSecret } = webhooks;
    const secrets: Partial<Record<keyof DeviceWebhooks, string | null>> = {
      ...(sealedReceiveSecret !== undefined && {
        onReceive: sealedReceiveSecret,
      }),
      ...(sealedWaitingSecret !== undefined && {
        onWaiting: sealedWaitingSecret,
      }),
    };
    try {
      return await prisma.$transaction(async (tx) => {
        // The scope (R1) and the lock: whatever follows is about a device that
        // this account owns, and that nobody is deleting.
        const { count } = await tx.device.updateMany({
          where: { id, account_id: accountId },
          data: { updated_at: new Date() },
        });
        if (count === 0) throw notFound();

        // Only the keys the caller supplied are written (undefined = leave
        // unchanged; null clears).
        for (const hook of DEVICE_WEBHOOK_HOOKS) {
          const url = webhooks[hook];
          const secret = secrets[hook];
          if (url === undefined && secret === undefined) continue;
          if (url) {
            // Only when it had no URL: the form saves it again on every edit,
            // and that must not restart it.
            await tx.device_webhook.updateMany({
              where: { device_id: id, hook, url: null },
              data: { enabled_at: new Date() },
            });
          }
          await tx.device_webhook.upsert({
            where: { device_id_hook: { device_id: id, hook } },
            create: {
              device_id: id,
              hook,
              url: url ?? null,
              secret_encrypted: secret ?? null,
              enabled_at: url ? new Date() : null,
            },
            update: {
              ...(url !== undefined && { url }),
              ...(url === null && { enabled_at: null }),
              ...(secret !== undefined && { secret_encrypted: secret }),
            },
          });
        }
        if (waiting) {
          await tx.device.updateMany({
            where: { id, account_id: accountId },
            data: {
              ...(waiting.maxChats !== undefined && {
                waiting_max_chats: waiting.maxChats,
              }),
              ...(waiting.maxWaitMinutes !== undefined && {
                waiting_max_wait_minutes: waiting.maxWaitMinutes,
              }),
              ...(waiting.messagesPerChat !== undefined && {
                waiting_messages_per_chat: waiting.messagesPerChat,
              }),
            },
          });
        }
        return this.toEntity(
          await tx.device.findUniqueOrThrow({
            where: { id },
            include: WITH_DETAILS,
          }),
        );
      });
    } catch (error) {
      if (error instanceof NotFoundError) throw error;
      throw mapPrismaError(error);
    }
  }

  async rename(
    accountId: string,
    id: string,
    name: string,
  ): Promise<AnyDevice> {
    try {
      // Scoped (R1): another account's id changes nothing and is a 404.
      const { count } = await prisma.device.updateMany({
        where: { id, account_id: accountId },
        data: { name },
      });
      if (count === 0) throw notFound();
    } catch (error) {
      if (error instanceof NotFoundError) throw error;
      // The DB @@unique(account_id, name).
      if (this.isPrismaCode(error, "P2002")) throw nameTaken();
      throw mapPrismaError(error);
    }
    const device = await this.findOne({ id, account_id: accountId });
    // Deleted between the two statements.
    if (!device) throw notFound();
    return device;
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
      if (result.count === 0) throw notFound();
    } catch (error) {
      if (error instanceof NotFoundError) throw error;
      throw mapPrismaError(error);
    }
  }

  private async findOne(
    where: Prisma.deviceWhereInput,
  ): Promise<AnyDevice | null> {
    const row = await prisma.device
      .findFirst({ where, include: WITH_DETAILS })
      .catch((error: unknown) => {
        throw mapPrismaError(error);
      });
    return row && this.toEntity(row);
  }

  private async findMany(where: Prisma.deviceWhereInput): Promise<DeviceRow[]> {
    try {
      return await prisma.device.findMany({
        where,
        include: WITH_DETAILS,
        orderBy: { created_at: "asc" },
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  private wrongType(): ConflictError {
    return new ConflictError(
      "This operation is not for this type of device",
      undefined,
      ErrorCodes.DEVICE_TYPE_MISMATCH,
    );
  }
}
