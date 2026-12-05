import { randomUUID } from "node:crypto";
import { prisma } from "@core/database/prisma/prisma-client";
import { PrismaDevicesRepository } from "@modules/devices/infrastructure/repository/prisma-devices.repository";
import { eventTypes } from "@modules/instagram/test/instagram.seed";
import { ErrorCodes } from "@shared/error/error-codes";
import { noTestDatabase } from "@test/database";
import { fakeContentCipher } from "@test/mocks";
import { PrismaInstagramAccountsRepository } from "./prisma-instagram-accounts.repository";

describe.skipIf(noTestDatabase)("PrismaInstagramAccountsRepository", () => {
  const sut = new PrismaInstagramAccountsRepository(fakeContentCipher());
  const devices = new PrismaDevicesRepository();
  let accountId: string;
  const instagramId = () => `1784${Date.now()}`;

  beforeEach(async () => {
    accountId = (await prisma.account.create({ data: { name: "ig spec" } })).id;
  });
  afterEach(() => prisma.account.delete({ where: { id: accountId } }));

  const register = (id = instagramId(), name = "Instagram") =>
    sut.register({
      accountId,
      name,
      webhookSecret: "s".repeat(64),
      instagramId: id,
      username: "cuidda.demo",
      token: "ig-token",
      tokenExpiresAt: null,
    });

  it("creates a device that only its type finds, with the token sealed", async () => {
    const deviceId = await register();
    const device = await devices.findInstagram(accountId, deviceId);
    expect(device?.toJSON()).toMatchObject({
      type: "INSTAGRAM",
      identifier: "@cuidda.demo",
      status: "PENDING_WEBHOOK",
    });
    await expect(devices.findById(accountId, deviceId)).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_TYPE_MISMATCH,
    });
    const row = await prisma.device_instagram.findUniqueOrThrow({
      where: { device_id: deviceId },
    });
    expect(row.token_encrypted).not.toBe("ig-token");
    expect((await sut.findCredentials(accountId, deviceId))?.token).toBe(
      "ig-token",
    );
    expect(await sut.findCredentials("another-account", deviceId)).toBeNull();
  });

  it("an account of Instagram is one device, and a name one per account", async () => {
    const id = instagramId();
    await register(id);
    await expect(register(id, "other")).rejects.toMatchObject({
      code: ErrorCodes.INSTAGRAM_ALREADY_REGISTERED,
    });
    await expect(register(instagramId())).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NAME_TAKEN,
    });
  });

  it("the first webhook makes it active, and each change is told once", async () => {
    const deviceId = await register();
    await sut.markWebhookReceivedInternal(deviceId, new Date());
    await sut.markWebhookReceivedInternal(deviceId, new Date());
    await sut.setStatusInternal(
      deviceId,
      "BLOCKED",
      "messages_access_disabled",
    );
    await sut.setStatusInternal(
      deviceId,
      "BLOCKED",
      "messages_access_disabled",
    );
    await sut.recoverInternal(deviceId);
    expect((await devices.findInstagram(accountId, deviceId))?.status).toBe(
      "ACTIVE",
    );
    expect(await eventTypes(deviceId)).toEqual([
      "official.status",
      "official.status",
      "official.status",
    ]);
  });

  it("lists the devices whose token ended, until they are marked", async () => {
    const now = new Date();
    const days = (count: number) =>
      new Date(now.getTime() + count * 24 * 60 * 60 * 1000);
    const withToken = async (expiresAt: Date) => {
      const deviceId = await register(instagramId(), randomUUID());
      await sut.updateToken(accountId, deviceId, {
        token: "ig-token",
        expiresAt,
      });
      return deviceId;
    };
    const ended = await withToken(days(-1));
    const soon = await withToken(days(5));
    const forever = await register(instagramId(), randomUUID());

    const listed = await sut.listExpiredTokenDevicesInternal(now, 10_000);
    expect(listed).toContain(ended);
    expect(listed).not.toContain(soon);
    expect(listed).not.toContain(forever);

    await sut.setStatusInternal(ended, "CREDENTIALS_INVALID", "auth_invalid");
    expect(
      await sut.listExpiredTokenDevicesInternal(now, 10_000),
    ).not.toContain(ended);
  });

  it("deleting takes the device away, and refuses another account's", async () => {
    const deviceId = await register();
    await expect(sut.delete("another-account", deviceId)).rejects.toMatchObject(
      {
        code: ErrorCodes.DEVICE_NOT_FOUND,
      },
    );
    await sut.delete(accountId, deviceId);
    expect(await sut.findCredentialsInternal(deviceId)).toBeNull();
  });
});
