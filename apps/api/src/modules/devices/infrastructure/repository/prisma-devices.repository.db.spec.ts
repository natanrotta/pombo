import { WAITING_LIMITS, type WaitingSettings } from "@pingo/shared-types";
import { prisma } from "@core/database/prisma/prisma-client";
import { noTestDatabase, seedDevice } from "@test/database";
import { PrismaDevicesRepository } from "./prisma-devices.repository";

const URL = "https://e.com/w";

describe.skipIf(noTestDatabase)("PrismaDevicesRepository (Postgres)", () => {
  const sut = new PrismaDevicesRepository();
  let device: Awaited<ReturnType<typeof seedDevice>>;

  const update = (
    data: Parameters<typeof sut.updateWebhooks>[2],
    accountId = device.accountId,
  ) => sut.updateWebhooks(accountId, device.deviceId, data);

  beforeEach(async () => {
    device = await seedDevice();
  });
  afterEach(() => device.remove());

  it("starts counting when onWaiting gets a URL, and not on later edits", async () => {
    expect((await update({ onReceive: URL })).waitingSince).toBeNull();

    const before = Date.now();
    const { waitingSince } = await update({ onWaiting: URL });
    expect(waitingSince!.getTime()).toBeGreaterThanOrEqual(before);
    expect(waitingSince!.getTime()).toBeLessThanOrEqual(Date.now());

    const edited = await update({
      onWaiting: `${URL}/2`,
      waiting: { maxChats: 3, messagesPerChat: 20 },
    });
    expect(edited.waitingSince).toEqual(waitingSince);
    expect(edited.waiting).toEqual({
      maxChats: 3,
      maxWaitMinutes: 15,
      messagesPerChat: 20,
    });

    expect((await update({ onWaiting: null })).waitingSince).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(
      (await update({ onWaiting: URL })).waitingSince!.getTime(),
    ).toBeGreaterThan(waitingSince!.getTime());
  });

  it("does not start it on another account's device", async () => {
    await expect(update({ onWaiting: URL }, "other")).rejects.toMatchObject({
      code: "DEVICE_NOT_FOUND",
    });
    expect(
      (await sut.findByIdInternal(device.deviceId))!.waitingSince,
    ).toBeNull();
  });

  it.each(Object.keys(WAITING_LIMITS) as (keyof WaitingSettings)[])(
    "the database and the API accept the same values for %s",
    async (field) => {
      const { min, max } = WAITING_LIMITS[field];
      for (const value of [min, max]) {
        const saved = await update({ waiting: { [field]: value } });
        expect(saved.waiting[field]).toBe(value);
      }
      for (const value of [min - 1, max + 1]) {
        await expect(update({ waiting: { [field]: value } })).rejects.toThrow();
      }
    },
  );

  it("lists only what can be checked now", async () => {
    const isListed = async (connectedBefore = new Date()) =>
      (await sut.listWaitingInternal(connectedBefore)).some(
        ({ id }) => id === device.deviceId,
      );
    const patch = (data: Parameters<typeof prisma.device.update>[0]["data"]) =>
      prisma.device.update({ where: { id: device.deviceId }, data });
    const connectedAt = new Date("2025-01-01T12:00:00Z");

    await update({ onWaiting: URL });
    await patch({
      status: "CONNECTED",
      last_connected_at: connectedAt,
      webhook_secret: "secret",
    });
    expect(await isListed()).toBe(true);
    expect(await isListed(new Date(connectedAt.getTime() - 1))).toBe(false);

    await patch({ status: "CONNECTING" });
    expect(await isListed()).toBe(false);
    await patch({ status: "CONNECTED" });
    await update({ onWaiting: null });
    expect(await isListed()).toBe(false);
  });
});
