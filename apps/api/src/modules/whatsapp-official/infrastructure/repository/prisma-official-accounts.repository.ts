import { inject, injectable } from "tsyringe";
import type { OfficialDeviceStatus } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { appendDeviceEvent } from "@core/database/append-device-event";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { Prisma } from "@generated/prisma/client";
import type { MetaHealth } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import type {
  IOfficialAccountsRepository,
  OfficialAccountSummary,
  ExpiringOfficialToken,
  OfficialCredentials,
  OfficialTarget,
  RegisterOfficialDeviceData,
} from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import { AppError, ConflictError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";

const WITH_ACCOUNT = {
  official_account: true,
} as const satisfies Prisma.device_whatsapp_officialInclude;

type OfficialRow = Prisma.device_whatsapp_officialGetPayload<{
  include: typeof WITH_ACCOUNT;
}>;

const alreadyRegistered = (): ConflictError =>
  new ConflictError(
    "This number or WhatsApp account is already in use",
    undefined,
    ErrorCodes.OFFICIAL_ALREADY_REGISTERED,
  );

@injectable()
export class PrismaOfficialAccountsRepository implements IOfficialAccountsRepository {
  constructor(
    @inject(DI_TOKENS.CredentialsCipher)
    private readonly cipher: IContentCipher,
  ) {}

  async register(data: RegisterOfficialDeviceData): Promise<string> {
    const { accountId, wabaId, phone } = data;
    const now = new Date();
    try {
      return await prisma.$transaction(async (tx) => {
        // Two registrations of one WABA at once, or a registration and the
        // deletion of its last device, take turns.
        await this.lockWaba(tx, wabaId);
        const existing = await tx.whatsapp_official_account.findUnique({
          where: { waba_id: wabaId },
        });
        if (existing && existing.account_id !== accountId) {
          throw alreadyRegistered();
        }
        const account =
          existing ??
          (await tx.whatsapp_official_account.create({
            data: {
              account_id: accountId,
              waba_id: wabaId,
              token_encrypted: "",
              token_checked_at: now,
            },
          }));
        // After the row exists: its id is part of the seal.
        await this.saveToken(tx, account.id, data.token, data.tokenExpiresAt);

        const device = await tx.device.create({
          select: { id: true },
          data: {
            account_id: accountId,
            type: "WHATSAPP_OFFICIAL",
            name: data.name,
            identifier: phone.displayPhoneNumber.replace(/\D/g, ""),
            signing_secret: data.webhookSecret,
          },
        });
        await tx.device_whatsapp_official.create({
          data: {
            device_id: device.id,
            account_id: accountId,
            official_account_id: account.id,
            phone_number_id: phone.id,
            display_phone_number: phone.displayPhoneNumber,
            verified_name: phone.verifiedName,
            quality_rating: phone.qualityRating,
            health_checked_at: now,
          },
        });
        return device.id;
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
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
          : alreadyRegistered();
      }
      throw mapPrismaError(error);
    }
  }

  async findCredentials(
    accountId: string,
    deviceId: string,
  ): Promise<OfficialCredentials | null> {
    return this.findOne({
      device_id: deviceId,
      device: { account_id: accountId },
    });
  }

  async findCredentialsInternal(
    deviceId: string,
  ): Promise<OfficialCredentials | null> {
    return this.findOne({ device_id: deviceId });
  }

  async findAccountCredentialsInternal(
    officialAccountId: string,
  ): Promise<OfficialCredentials | null> {
    return this.findOne({ official_account_id: officialAccountId });
  }

  async updateToken(
    accountId: string,
    officialAccountId: string,
    token: string,
    expiresAt: Date | null,
  ): Promise<void> {
    try {
      const account = await prisma.whatsapp_official_account.findFirst({
        where: { id: officialAccountId, account_id: accountId },
        include: { devices: true },
      });
      if (!account) throw this.notFound();
      await prisma.$transaction((tx) =>
        this.saveToken(tx, account.id, token, expiresAt),
      );
      for (const device of account.devices) {
        if (device.status !== "CREDENTIALS_INVALID") continue;
        await this.recoverInternal(device.device_id);
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw mapPrismaError(error);
    }
  }

  async delete(accountId: string, deviceId: string): Promise<boolean> {
    try {
      return await prisma.$transaction(async (tx) => {
        const found = await tx.device_whatsapp_official.findFirst({
          where: { device_id: deviceId, device: { account_id: accountId } },
          include: WITH_ACCOUNT,
        });
        if (!found) throw this.notFound();
        await this.lockWaba(tx, found.official_account.waba_id);
        // First the chats, as in `official-chat.transaction.ts`: the cascade
        // locks its rows in any order, and could deadlock with a send.
        await tx.$executeRaw`
          SELECT 1 FROM chat WHERE device_id = ${deviceId}
          ORDER BY id FOR UPDATE`;
        await tx.device.deleteMany({
          where: { id: deviceId, account_id: accountId },
        });
        const { count } = await tx.whatsapp_official_account.deleteMany({
          where: { id: found.official_account_id, devices: { none: {} } },
        });
        return count > 0;
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw mapPrismaError(error);
    }
  }

  async listAccounts(accountId: string): Promise<OfficialAccountSummary[]> {
    try {
      const rows = await prisma.whatsapp_official_account.findMany({
        where: { account_id: accountId },
        select: {
          id: true,
          waba_id: true,
          devices: {
            where: { account_id: accountId },
            select: { device_id: true },
            orderBy: { device: { created_at: "asc" } },
          },
        },
        orderBy: { created_at: "asc" },
      });
      return rows.map((row) => ({
        officialAccountId: row.id,
        wabaId: row.waba_id,
        deviceIds: row.devices.map(({ device_id }) => device_id),
      }));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findByPhoneNumberInternal(
    phoneNumberId: string,
  ): Promise<OfficialTarget | null> {
    try {
      const row = await prisma.device_whatsapp_official.findUnique({
        where: { phone_number_id: phoneNumberId },
        select: { device_id: true, device: { select: { account_id: true } } },
      });
      return (
        row && { accountId: row.device.account_id, deviceId: row.device_id }
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findAccountByWabaInternal(wabaId: string): Promise<string | null> {
    try {
      const row = await prisma.whatsapp_official_account.findUnique({
        where: { waba_id: wabaId },
        select: { id: true },
      });
      return row?.id ?? null;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async setStatusInternal(
    deviceIds: string[],
    status: OfficialDeviceStatus,
    reason: string | null,
  ): Promise<void> {
    try {
      for (const deviceId of deviceIds) {
        await prisma.$transaction(async (tx) => {
          const { count } = await tx.device_whatsapp_official.updateMany({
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
      }
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async recoverInternal(deviceId: string): Promise<void> {
    try {
      const row = await prisma.device_whatsapp_official.findUnique({
        where: { device_id: deviceId },
        select: { first_webhook_at: true },
      });
      if (!row) return;
      await this.setStatusInternal(
        [deviceId],
        row.first_webhook_at ? "ACTIVE" : "PENDING_WEBHOOK",
        null,
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async listExpiringTokensInternal(
    after: Date,
    before: Date,
    limit: number,
  ): Promise<ExpiringOfficialToken[]> {
    try {
      const rows = await prisma.whatsapp_official_account.findMany({
        where: { token_expires_at: { gt: after, lte: before } },
        orderBy: { token_expires_at: "asc" },
        take: limit,
      });
      return rows.flatMap((row) =>
        row.token_expires_at
          ? [
              {
                officialAccountId: row.id,
                token: this.cipher.open(
                  tokenContext(row.id),
                  row.token_encrypted,
                ),
                expiresAt: row.token_expires_at,
                savedAt: row.token_checked_at,
              },
            ]
          : [],
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async renewTokenInternal(
    officialAccountId: string,
    renewed: { token: string; expiresAt: Date | null },
    savedAt: Date,
  ): Promise<boolean> {
    try {
      const { count } = await prisma.whatsapp_official_account.updateMany({
        where: { id: officialAccountId, token_checked_at: savedAt },
        data: {
          token_encrypted: this.cipher.seal(
            tokenContext(officialAccountId),
            renewed.token,
          ),
          token_expires_at: renewed.expiresAt,
          token_checked_at: new Date(),
        },
      });
      return count > 0;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async listSiblingsInternal(deviceId: string): Promise<string[]> {
    try {
      const rows = await prisma.device_whatsapp_official.findMany({
        where: {
          official_account: { devices: { some: { device_id: deviceId } } },
        },
        select: { device_id: true },
        orderBy: { device_id: "asc" },
      });
      return rows.map((row) => row.device_id);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async markWebhookReceivedInternal(
    deviceId: string,
    now: Date,
  ): Promise<void> {
    try {
      const { count } = await prisma.device_whatsapp_official.updateMany({
        where: { device_id: deviceId, first_webhook_at: null },
        data: { first_webhook_at: now },
      });
      if (count === 0) return;
      const row = await prisma.device_whatsapp_official.findUnique({
        where: { device_id: deviceId },
        select: { status: true },
      });
      if (row?.status !== "PENDING_WEBHOOK") return;
      await this.setStatusInternal([deviceId], "ACTIVE", null);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async saveHealthInternal(
    deviceId: string,
    health: MetaHealth,
    now: Date,
  ): Promise<void> {
    try {
      await prisma.device_whatsapp_official.updateMany({
        where: { device_id: deviceId },
        data: {
          display_phone_number: health.displayPhoneNumber,
          verified_name: health.verifiedName,
          quality_rating: health.qualityRating,
          health_checked_at: now,
        },
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async claimHealthChecksInternal(now: Date, limit: number): Promise<string[]> {
    try {
      const rows = await prisma.$queryRaw<{ device_id: string }[]>`
        UPDATE device_whatsapp_official SET health_checked_at = ${now}
        WHERE device_id IN (
          SELECT device_id FROM device_whatsapp_official
          WHERE health_checked_at IS NULL
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED)
        RETURNING device_id`;
      return rows.map((row) => row.device_id);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async requestHealthChecksInternal(wabaId: string): Promise<void> {
    try {
      await prisma.device_whatsapp_official.updateMany({
        where: { official_account: { waba_id: wabaId } },
        data: { health_checked_at: null },
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async existsInternal(deviceId: string): Promise<boolean> {
    try {
      const count = await prisma.device_whatsapp_official.count({
        where: { device_id: deviceId },
      });
      return count > 0;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  private async findOne(
    where: Prisma.device_whatsapp_officialWhereInput,
  ): Promise<OfficialCredentials | null> {
    try {
      const row = await prisma.device_whatsapp_official.findFirst({
        where,
        include: WITH_ACCOUNT,
      });
      return row && this.toCredentials(row);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  private toCredentials(row: OfficialRow): OfficialCredentials {
    const account = row.official_account;
    return {
      deviceId: row.device_id,
      officialAccountId: account.id,
      wabaId: account.waba_id,
      phoneNumberId: row.phone_number_id,
      status: row.status,
      token: this.cipher.open(
        tokenContext(account.id),
        account.token_encrypted,
      ),
    };
  }

  private async lockWaba(
    tx: Prisma.TransactionClient,
    wabaId: string,
  ): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`waba:${wabaId}`}, 0))`;
  }

  private async saveToken(
    tx: Prisma.TransactionClient,
    id: string,
    token: string,
    expiresAt: Date | null,
  ): Promise<void> {
    await tx.whatsapp_official_account.update({
      where: { id },
      data: {
        token_encrypted: this.cipher.seal(tokenContext(id), token),
        token_expires_at: expiresAt,
        token_checked_at: new Date(),
      },
    });
  }

  private notFound(): NotFoundError {
    return new NotFoundError(
      "Device not found",
      undefined,
      ErrorCodes.DEVICE_NOT_FOUND,
    );
  }
}

/** A token moved to another row does not open. */
const tokenContext = (officialAccountId: string): string =>
  `${officialAccountId}:meta-token`;
