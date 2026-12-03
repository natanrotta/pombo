import { WAITING_LIMITS, type WaitingSettings } from "@pingo/shared-types";
import { prisma } from "@core/database/prisma/prisma-client";
import { Device } from "@modules/devices/domain/entity/device.entity";
import { OfficialDevice } from "@modules/devices/domain/entity/official-device.entity";
import {
  noTestDatabase,
  seedDevice,
  type SeededDevice,
  type SeededOfficialDevice,
  seedOfficialDevice,
} from "@test/database";
import { PrismaDevicesRepository } from "./prisma-devices.repository";

const URL = "https://e.com/w";

describe.skipIf(noTestDatabase)("PrismaDevicesRepository (Postgres)", () => {
  const sut = new PrismaDevicesRepository();
  let device: SeededDevice;
  let official: SeededOfficialDevice;

  const update = async (
    data: Parameters<typeof sut.updateWebhooks>[2],
    accountId = device.accountId,
  ): Promise<Device> =>
    (await sut.updateWebhooks(accountId, device.deviceId, data)) as Device;
  const hook = (name: string, deviceId = device.deviceId) =>
    prisma.device_webhook.findUnique({
      where: { device_id_hook: { device_id: deviceId, hook: name } },
    });

  beforeEach(async () => {
    [device, official] = await Promise.all([
      seedDevice(),
      seedOfficialDevice(),
    ]);
  });
  afterEach(() => Promise.all([device.remove(), official.remove()]));

  it("creates an unofficial device that the connector can see", async () => {
    const created = await sut.create({
      accountId: device.accountId,
      name: "Loja",
      webhookSecret: "signing",
      syncHistory: true,
    });
    expect(created.status).toBe("DISCONNECTED");
    expect(created.toJSON().syncHistory).toBe(true);
    expect(created.webhookSecret).toBe("signing");
    expect(created.waitingSince).toBeNull();
    expect(created.waiting).toEqual({
      maxChats: 10,
      maxWaitMinutes: 15,
      messagesPerChat: 15,
    });
    expect(
      await prisma.device_whatsapp.count({ where: { device_id: created.id } }),
    ).toBe(1);
    expect(await sut.findByName(device.accountId, "Loja")).toEqual(created);

    await expect(
      sut.create({
        accountId: device.accountId,
        name: "Loja",
        webhookSecret: "other",
        syncHistory: false,
      }),
    ).rejects.toMatchObject({ code: "DEVICE_NAME_TAKEN" });
    expect(
      await prisma.device.count({ where: { account_id: device.accountId } }),
    ).toBe(2);
  });

  describe("the two types", () => {
    it("reads an official device with what its WABA has", async () => {
      const expiresAt = new Date("2027-01-01T00:00:00Z");
      const firstWebhookAt = new Date("2026-01-01T00:00:00Z");
      await prisma.whatsapp_official_account.update({
        where: { id: official.officialAccountId },
        data: {
          waba_id: `waba-${official.deviceId}`,
          token_expires_at: expiresAt,
        },
      });
      await prisma.device_whatsapp_official.update({
        where: { device_id: official.deviceId },
        data: {
          status: "BLOCKED",
          status_reason: "account_restricted",
          verified_name: "Loja",
          quality_rating: "GREEN",
          first_webhook_at: firstWebhookAt,
        },
      });
      await sut.updateWebhooks(official.accountId, official.deviceId, {
        onReceive: URL,
        sealedReceiveSecret: "sealed-receive",
      });

      const found = await sut.findOfficial(
        official.accountId,
        official.deviceId,
      );
      expect(found).toBeInstanceOf(OfficialDevice);
      expect(found!.officialAccountId).toBe(official.officialAccountId);
      expect(found!.webhookSecret).toBe("secret");
      expect(found!.sealedReceiveSecret).toBe("sealed-receive");
      expect(found!.toJSON()).toMatchObject({
        type: "WHATSAPP_OFFICIAL",
        id: official.deviceId,
        identifier: "5511999990000",
        wabaId: `waba-${official.deviceId}`,
        phoneNumberId: official.phoneNumberId,
        displayPhoneNumber: "+55 11 99999-0000",
        verifiedName: "Loja",
        qualityRating: "GREEN",
        status: "BLOCKED",
        statusReason: "account_restricted",
        tokenExpiresAt: expiresAt.toISOString(),
        firstWebhookAt: firstWebhookAt.toISOString(),
        hasReceiveSecret: true,
      });
      expect(JSON.stringify(found)).not.toContain("sealed");

      for (const same of [
        await sut.findAny(official.accountId, official.deviceId),
        await sut.findByIdInternal(official.deviceId),
        (await sut.list(official.accountId))[0],
      ]) {
        expect(same).toEqual(found);
      }
    });

    it("never finds a device as the other type", async () => {
      const mismatch = { code: "DEVICE_TYPE_MISMATCH" };
      await expect(
        sut.findById(official.accountId, official.deviceId),
      ).rejects.toMatchObject(mismatch);
      await expect(
        sut.findOfficial(device.accountId, device.deviceId),
      ).rejects.toMatchObject(mismatch);

      expect(
        await sut.findById(device.accountId, device.deviceId),
      ).toBeInstanceOf(Device);
    });

    it("hides the type of another account's device", async () => {
      expect(
        await sut.findById(device.accountId, official.deviceId),
      ).toBeNull();
      expect(
        await sut.findOfficial(official.accountId, device.deviceId),
      ).toBeNull();
      expect(await sut.findAny(device.accountId, official.deviceId)).toBeNull();
      await expect(
        sut.delete(device.accountId, official.deviceId),
      ).rejects.toMatchObject({ code: "DEVICE_NOT_FOUND" });
    });

    it("finds the ref of either type, only in its account", async () => {
      expect(await sut.findRef(device.accountId, device.deviceId)).toEqual({
        id: device.deviceId,
        accountId: device.accountId,
        type: "WHATSAPP",
      });
      expect(await sut.findRef(official.accountId, official.deviceId)).toEqual({
        id: official.deviceId,
        accountId: official.accountId,
        type: "WHATSAPP_OFFICIAL",
      });
      expect(await sut.findRef(device.accountId, official.deviceId)).toBeNull();
    });

    it("the database refuses the details of the other type", async () => {
      await expect(
        prisma.device_whatsapp.create({
          data: { device_id: official.deviceId },
        }),
      ).rejects.toThrow();
      await expect(
        prisma.device_whatsapp.create({
          data: { device_id: official.deviceId, type: "WHATSAPP_OFFICIAL" },
        }),
      ).rejects.toThrow();
    });

    it("the alerts are about both", async () => {
      await prisma.device.update({
        where: { id: device.deviceId },
        data: { identifier: "5511999990001" },
      });
      const types = new Map(
        (await sut.listForAlertsInternal()).map(({ id, type }) => [id, type]),
      );
      expect(types.get(device.deviceId)).toBe("WHATSAPP");
      expect(types.get(official.deviceId)).toBe("WHATSAPP_OFFICIAL");
    });

    it("an official one keeps its waiting settings, and is checked only while active", async () => {
      const update = (
        data: Parameters<typeof sut.updateWebhooks>[2],
      ): ReturnType<typeof sut.updateWebhooks> =>
        sut.updateWebhooks(official.accountId, official.deviceId, data);
      const isListed = async () =>
        // It has no session, so when it connected does not matter.
        (await sut.listWaitingInternal(new Date(0))).some(
          ({ id }) => id === official.deviceId,
        );
      const setStatus = (status: "ACTIVE" | "BLOCKED") =>
        prisma.device_whatsapp_official.update({
          where: { device_id: official.deviceId },
          data: { status },
        });

      const saved = await update({
        onWaiting: URL,
        sealedWaitingSecret: "sealed",
        waiting: { maxChats: 3 },
      });
      expect(saved.waiting).toEqual({
        maxChats: 3,
        maxWaitMinutes: 15,
        messagesPerChat: 15,
      });
      expect(saved.waitingSince).toBeInstanceOf(Date);
      expect(saved.sealedWaitingSecret).toBe("sealed");

      expect(await isListed()).toBe(false); // PENDING_WEBHOOK
      await setStatus("ACTIVE");
      expect(await isListed()).toBe(true);
      await setStatus("BLOCKED");
      expect(await isListed()).toBe(false);
      await setStatus("ACTIVE");
      expect((await update({ onWaiting: null })).waitingSince).toBeNull();
      expect(await isListed()).toBe(false);
    });
  });

  it("keeps the secret of a receiver whose URL was cleared", async () => {
    await update({ onReceive: URL, sealedReceiveSecret: "sealed" });
    const cleared = await update({ onReceive: null });
    expect(cleared.webhooks.onReceive).toBeNull();
    expect(cleared.sealedReceiveSecret).toBe("sealed");
    expect(await hook("onReceive")).toMatchObject({
      url: null,
      enabled_at: null,
    });

    const back = await update({ onReceive: URL });
    expect(back.sealedReceiveSecret).toBe("sealed");
    expect((await update({ sealedReceiveSecret: null })).webhooks).toEqual(
      back.webhooks,
    );
    expect((await hook("onReceive"))!.secret_encrypted).toBeNull();
  });

  it("writes only the webhooks it was given", async () => {
    await update({ onReceive: URL, onSend: `${URL}/send` });
    const { webhooks } = await update({ onSend: null, onReceive: undefined });
    expect(webhooks).toEqual({
      onConnect: null,
      onDisconnect: null,
      onReceive: URL,
      onMessageStatus: null,
      onSend: null,
      onWaiting: null,
      onComment: null,
      onMention: null,
    });
    expect(await hook("onConnect")).toBeNull();
  });

  it("starts counting when onWaiting gets a URL, and not on later edits", async () => {
    expect((await update({ onReceive: URL })).waitingSince).toBeNull();
    // A secret alone turns nothing on.
    expect(
      (await update({ sealedWaitingSecret: "sealed" })).waitingSince,
    ).toBeNull();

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
    expect((await hook("onWaiting"))!.enabled_at).toEqual(waitingSince);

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
    expect(await hook("onWaiting")).toBeNull();
    const found = await sut.findById(device.accountId, device.deviceId);
    expect(found!.waitingSince).toBeNull();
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
    const patch = (
      data: Parameters<typeof prisma.device_whatsapp.update>[0]["data"],
    ) =>
      prisma.device_whatsapp.update({
        where: { device_id: device.deviceId },
        data,
      });
    const connectedAt = new Date("2025-01-01T12:00:00Z");

    await update({ onWaiting: URL });
    expect(await isListed()).toBe(false);
    await patch({ status: "CONNECTED", last_connected_at: connectedAt });
    expect(await isListed()).toBe(true);
    expect(await isListed(new Date(connectedAt.getTime() - 1))).toBe(false);

    await patch({ status: "CONNECTING" });
    expect(await isListed()).toBe(false);
    await patch({ status: "CONNECTED" });
    await update({ onWaiting: null });
    expect(await isListed()).toBe(false);
  });

  it("renames a device of either type, only in its account", async () => {
    const renamed = await sut.rename(device.accountId, device.deviceId, "Loja");
    expect(renamed).toBeInstanceOf(Device);
    expect(renamed.name).toBe("Loja");

    const renamedOfficial = await sut.rename(
      official.accountId,
      official.deviceId,
      "Oficial",
    );
    expect(renamedOfficial).toBeInstanceOf(OfficialDevice);
    expect(renamedOfficial.name).toBe("Oficial");

    await expect(
      sut.rename(official.accountId, device.deviceId, "Outro"),
    ).rejects.toMatchObject({ code: "DEVICE_NOT_FOUND" });
    expect((await sut.findByIdInternal(device.deviceId))?.name).toBe("Loja");
  });

  it("refuses to rename to the name of another device of the account", async () => {
    await sut.create({
      accountId: device.accountId,
      name: "Loja",
      webhookSecret: "signing",
      syncHistory: false,
    });

    await expect(
      sut.rename(device.accountId, device.deviceId, "Loja"),
    ).rejects.toMatchObject({ code: "DEVICE_NAME_TAKEN" });
  });

  it("deletes a device of either type with its details", async () => {
    for (const { accountId, deviceId } of [device, official]) {
      await sut.updateWebhooks(accountId, deviceId, { onReceive: URL });
      await sut.delete(accountId, deviceId);
      expect(await sut.findByIdInternal(deviceId)).toBeNull();
      expect(await hook("onReceive", deviceId)).toBeNull();
    }
    expect(
      await prisma.device_whatsapp_official.count({
        where: { device_id: official.deviceId },
      }),
    ).toBe(0);
  });
});
