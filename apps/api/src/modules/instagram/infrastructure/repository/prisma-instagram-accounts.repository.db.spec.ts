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
      api: "FACEBOOK",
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

  it("a renewed token never replaces one pasted after it was read", async () => {
    const deviceId = await register();
    const readAt = (await sut.findCredentials(accountId, deviceId))!
      .tokenChangedAt;
    await sut.updateToken(accountId, deviceId, {
      token: "pasted",
      api: "INSTAGRAM",
      expiresAt: null,
    });
    expect(
      await sut.refreshTokenInternal(
        deviceId,
        { token: "renewed", expiresAt: null },
        readAt,
      ),
    ).toBe(false);
    expect((await sut.findCredentials(accountId, deviceId))?.token).toBe(
      "pasted",
    );

    const now = (await sut.findCredentials(accountId, deviceId))!
      .tokenChangedAt;
    expect(
      await sut.refreshTokenInternal(
        deviceId,
        { token: "renewed", expiresAt: null },
        now,
      ),
    ).toBe(true);
    expect((await sut.findCredentials(accountId, deviceId))?.token).toBe(
      "renewed",
    );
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

  it("lists only the tokens of Instagram's login that end in the window", async () => {
    const now = new Date();
    const days = (count: number) =>
      new Date(now.getTime() + count * 24 * 60 * 60 * 1000);
    const withToken = async (
      api: "INSTAGRAM" | "FACEBOOK",
      expiresAt: Date,
    ) => {
      const deviceId = await register(instagramId(), randomUUID());
      await sut.updateToken(accountId, deviceId, {
        token: "ig-token",
        api,
        expiresAt,
      });
      return deviceId;
    };
    const soon = await withToken("INSTAGRAM", days(5));
    const far = await withToken("INSTAGRAM", days(40));
    const expired = await withToken("INSTAGRAM", days(-1));
    const page = await withToken("FACEBOOK", days(5));
    const forever = await register(instagramId(), randomUUID());

    const listed = (
      await sut.listExpiringTokensInternal(now, days(10), 10_000)
    ).map(({ deviceId }) => deviceId);
    expect(listed).toContain(soon);
    for (const other of [far, expired, page, forever]) {
      expect(listed).not.toContain(other);
    }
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
