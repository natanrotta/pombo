import { inject, injectable } from "tsyringe";
import type { InstagramApi, OfficialDeviceStatus } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { appendDeviceEvent } from "@core/database/append-device-event";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { Prisma } from "@generated/prisma/client";
import type {
  IInstagramAccountsRepository,
  InstagramCredentials,
  InstagramTarget,
  RegisterInstagramDeviceData,
} from "@modules/instagram/domain/repository/instagram-accounts-repository.interface";
import { AppError, ConflictError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";

type Row = Prisma.device_instagramGetPayload<object>;

/** A token moved to another row does not open. */
const tokenContext = (deviceId: string): string =>
  `${deviceId}:instagram-token`;

const notFound = (): NotFoundError =>
  new NotFoundError("Device not found", undefined, ErrorCodes.DEVICE_NOT_FOUND);

@injectable()
export class PrismaInstagramAccountsRepository implements IInstagramAccountsRepository {
  constructor(
    @inject(DI_TOKENS.CredentialsCipher)
    private readonly cipher: IContentCipher,
  ) {}

  async register(data: RegisterInstagramDeviceData): Promise<string> {
    const now = new Date();
    try {
      return await prisma.$transaction(async (tx) => {
        const device = await tx.device.create({
          select: { id: true },
          data: {
            account_id: data.accountId,
            type: "INSTAGRAM",
            name: data.name,
            signing_secret: data.webhookSecret,
          },
        });
        await tx.device_instagram.create({
          data: {
            device_id: device.id,
            account_id: data.accountId,
            instagram_id: data.instagramId,
            username: data.username,
            api: data.api,
            // After the row exists: its id is part of the seal.
            token_encrypted: this.cipher.seal(
              tokenContext(device.id),
              data.token,
            ),
            token_expires_at: data.tokenExpiresAt,
            token_changed_at: now,
            health_checked_at: now,
          },
        });
        return device.id;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        // The name is the only unique one of `device`.
        throw error.meta?.["modelName"] === "device"
          ? new ConflictError(
              "A device with this name already exists",
              undefined,
              ErrorCodes.DEVICE_NAME_TAKEN,
            )
          : new ConflictError(
              "This Instagram account is already in use",
              undefined,
              ErrorCodes.INSTAGRAM_ALREADY_REGISTERED,
            );
      }
      throw mapPrismaError(error);
    }
  }

  async findCredentials(
    accountId: string,
    deviceId: string,
  ): Promise<InstagramCredentials | null> {
    return this.findOne({ device_id: deviceId, account_id: accountId });
  }

  async findCredentialsInternal(
    deviceId: string,
  ): Promise<InstagramCredentials | null> {
    return this.findOne({ device_id: deviceId });
  }

  async updateToken(
    accountId: string,
    deviceId: string,
    token: { token: string; api: InstagramApi; expiresAt: Date | null },
  ): Promise<void> {
    try {
      const { count } = await prisma.device_instagram.updateMany({
        where: { device_id: deviceId, account_id: accountId },
        data: {
          token_encrypted: this.cipher.seal(
            tokenContext(deviceId),
            token.token,
          ),
          api: token.api,
          token_expires_at: token.expiresAt,
          token_changed_at: new Date(),
        },
      });
      if (count === 0) throw notFound();
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw mapPrismaError(error);
    }
  }

  async delete(accountId: string, deviceId: string): Promise<void> {
    try {
      await prisma.$transaction(async (tx) => {
        // First the chats, as the official devices do: the cascade locks its
        // rows in any order, and could deadlock with a send.
        await tx.$executeRaw`
          SELECT 1 FROM chat WHERE device_id = ${deviceId}
          ORDER BY id FOR UPDATE`;
        const { count } = await tx.device.deleteMany({
          where: { id: deviceId, account_id: accountId, type: "INSTAGRAM" },
        });
        if (count === 0) throw notFound();
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw mapPrismaError(error);
    }
  }

  async findByInstagramIdInternal(
    instagramId: string,
  ): Promise<InstagramTarget | null> {
    try {
      const row = await prisma.device_instagram.findUnique({
        where: { instagram_id: instagramId },
        select: {
          device_id: true,
          account_id: true,
          instagram_id: true,
          username: true,
        },
      });
      return (
        row && {
          accountId: row.account_id,
          deviceId: row.device_id,
          instagramId: row.instagram_id,
          username: row.username,
        }
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async setStatusInternal(
    deviceId: string,
    status: OfficialDeviceStatus,
    reason: string | null,
  ): Promise<void> {
    try {
      await prisma.$transaction(async (tx) => {
        const { count } = await tx.device_instagram.updateMany({
          where: {
            device_id: deviceId,
            OR: [
              { status: { not: status } },
              // `not` alone would also drop the rows with no reason.
              ...(reason === null
                ? [{ status_reason: { not: null } }]
                : [
                    { status_reason: null },
                    { status_reason: { not: reason } },
                  ]),
            ],
          },
          data: {
            status,
            status_reason: reason,
            status_changed_at: new Date(),
          },
        });
        if (count === 0) return;
        await appendDeviceEvent(tx, deviceId, "official.status", {
          status,
          ...(reason === null ? {} : { reason }),
        });
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async recoverInternal(deviceId: string): Promise<void> {
    try {
      const row = await prisma.device_instagram.findUnique({
        where: { device_id: deviceId },
        select: { first_webhook_at: true },
      });
      if (!row) return;
      await this.setStatusInternal(
        deviceId,
        row.first_webhook_at ? "ACTIVE" : "PENDING_WEBHOOK",
        null,
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async markWebhookReceivedInternal(
    deviceId: string,
    now: Date,
  ): Promise<void> {
    try {
      const { count } = await prisma.device_instagram.updateMany({
        where: { device_id: deviceId, first_webhook_at: null },
        data: { first_webhook_at: now },
      });
      if (count === 0) return;
      const row = await prisma.device_instagram.findUnique({
        where: { device_id: deviceId },
        select: { status: true },
      });
      if (row?.status !== "PENDING_WEBHOOK") return;
      await this.setStatusInternal(deviceId, "ACTIVE", null);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async saveHealthInternal(
    deviceId: string,
    data: { username: string },
    now: Date,
  ): Promise<void> {
    try {
      await prisma.device_instagram.updateMany({
        where: { device_id: deviceId },
        data: { username: data.username, health_checked_at: now },
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async refreshTokenInternal(
    deviceId: string,
    token: { token: string; expiresAt: Date | null },
    readAt: Date,
  ): Promise<boolean> {
    try {
      const { count } = await prisma.device_instagram.updateMany({
        where: { device_id: deviceId, token_changed_at: readAt },
        data: {
          token_encrypted: this.cipher.seal(
            tokenContext(deviceId),
            token.token,
          ),
          token_expires_at: token.expiresAt,
          token_changed_at: new Date(),
        },
      });
      return count > 0;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async claimHealthChecksInternal(
    before: Date,
    now: Date,
    limit: number,
  ): Promise<string[]> {
    try {
      const rows = await prisma.$queryRaw<{ device_id: string }[]>`
        UPDATE device_instagram SET health_checked_at = ${now}
        WHERE device_id IN (
          SELECT device_id FROM device_instagram
          WHERE health_checked_at IS NULL OR health_checked_at < ${before}
          ORDER BY health_checked_at NULLS FIRST
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED)
        RETURNING device_id`;
      return rows.map((row) => row.device_id);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async existsInternal(deviceId: string): Promise<boolean> {
    try {
      const count = await prisma.device_instagram.count({
        where: { device_id: deviceId },
      });
      return count > 0;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  private async findOne(
    where: Prisma.device_instagramWhereInput,
  ): Promise<InstagramCredentials | null> {
    try {
      const row = await prisma.device_instagram.findFirst({ where });
      return row && this.toCredentials(row);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  private toCredentials(row: Row): InstagramCredentials {
    return {
      accountId: row.account_id,
      deviceId: row.device_id,
      instagramId: row.instagram_id,
      username: row.username,
      api: row.api,
      status: row.status,
      token: this.cipher.open(tokenContext(row.device_id), row.token_encrypted),
      tokenChangedAt: row.token_changed_at,
      tokenExpiresAt: row.token_expires_at,
    };
  }
}
