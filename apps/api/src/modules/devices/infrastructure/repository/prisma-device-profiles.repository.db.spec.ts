import { prisma } from "@core/database/prisma/prisma-client";
import {
  noTestDatabase,
  seedDevice,
  seedOfficialDevice,
  type SeededDevice,
  type SeededOfficialDevice,
} from "@test/database";
import { PrismaDeviceProfilesRepository } from "./prisma-device-profiles.repository";

describe.skipIf(noTestDatabase)(
  "PrismaDeviceProfilesRepository (Postgres)",
  () => {
    const sut = new PrismaDeviceProfilesRepository();
    let device: SeededDevice;
    let official: SeededOfficialDevice;

    const minutesAgo = (minutes: number) =>
      new Date(Date.now() - minutes * 60_000);
    /** Only ours: other specs keep devices in the same database. */
    const claim = async (overdueBefore = minutesAgo(5)) =>
      (await sut.claimPendingInternal(overdueBefore, new Date(), 1000))
        .map(({ deviceId }) => deviceId)
        .filter((id) => [device.deviceId, official.deviceId].includes(id));
    const row = (id: string) =>
      prisma.device.findUniqueOrThrow({ where: { id } });

    beforeEach(async () => {
      [device, official] = await Promise.all([
        seedDevice(),
        seedOfficialDevice(),
      ]);
      // Not due yet: the official one was refreshed after it became usable.
      await prisma.device.update({
        where: { id: official.deviceId },
        data: { profile_checked_at: new Date(Date.now() + 1000) },
      });
    });
    afterEach(async () => {
      await Promise.all([device.remove(), official.remove()]);
    });

    it("scopes the request and the photo by account (R1)", async () => {
      expect(
        await sut.request(official.accountId, device.deviceId, new Date()),
      ).toBe(false);
      expect((await row(device.deviceId)).profile_requested_at).toBeNull();
      expect(
        await sut.request(device.accountId, device.deviceId, new Date()),
      ).toBe(true);

      await prisma.device.update({
        where: { id: device.deviceId },
        data: { avatar_key: "avatars/a/d/device/v1" },
      });
      expect(await sut.findAvatarKey(device.accountId, device.deviceId)).toBe(
        "avatars/a/d/device/v1",
      );
      expect(
        await sut.findAvatarKey(official.accountId, device.deviceId),
      ).toBeNull();
    });

    it("finds an asked refresh only once its job may be lost", async () => {
      expect(await claim()).toEqual([]);
      await sut.request(device.accountId, device.deviceId, new Date());
      // Told to a worker when asked.
      expect(await claim()).toEqual([]);
      expect(await sut.stateInternal(device.deviceId)).toBe("pending");
      // That job was lost: the sweep tells another one, once.
      expect(await claim(new Date(Date.now() + 1000))).toEqual([
        device.deviceId,
      ]);
      expect(await claim()).toEqual([]);
    });

    it("refreshes by itself a device that connected after its last refresh", async () => {
      await prisma.device_whatsapp.update({
        where: { device_id: device.deviceId },
        data: { status: "CONNECTED", last_connected_at: new Date() },
      });
      expect(await claim()).toEqual([device.deviceId]);
      await sut.saveInternal(device.deviceId, null, new Date());
      expect(await sut.stateInternal(device.deviceId)).toBe("done");
      expect(await claim(new Date(Date.now() + 1000))).toEqual([]);

      // An official number whose status changed since.
      await prisma.device_whatsapp_official.update({
        where: { device_id: official.deviceId },
        data: {
          status: "ACTIVE",
          status_changed_at: new Date(Date.now() + 5000),
        },
      });
      expect(await claim()).toEqual([official.deviceId]);
    });

    it("saves the profile and the handle of each type, and ends the refresh", async () => {
      await sut.request(device.accountId, device.deviceId, new Date());
      const now = new Date();
      expect(
        await sut.saveInternal(
          device.deviceId,
          {
            name: "Loja",
            about: "Doces",
            handle: "5511988887777",
            avatarKey: "avatars/a/d/device/v2",
          },
          now,
        ),
      ).toBe(true);
      expect(await row(device.deviceId)).toMatchObject({
        profile_name: "Loja",
        profile_about: "Doces",
        identifier: "5511988887777",
        avatar_key: "avatars/a/d/device/v2",
        profile_requested_at: null,
        profile_checked_at: now,
      });

      // No photo key: the stored one stays.
      await sut.saveInternal(
        device.deviceId,
        { name: "Loja 2", about: null, handle: null, avatarKey: undefined },
        now,
      );
      expect(await row(device.deviceId)).toMatchObject({
        profile_name: "Loja 2",
        identifier: "5511988887777",
        avatar_key: "avatars/a/d/device/v2",
      });

      await sut.saveInternal(
        official.deviceId,
        {
          name: "Loja Oficial",
          about: null,
          handle: "+55 11 98888-7777",
          avatarKey: null,
        },
        now,
      );
      expect(
        await prisma.device_whatsapp_official.findUniqueOrThrow({
          where: { device_id: official.deviceId },
        }),
      ).toMatchObject({
        verified_name: "Loja Oficial",
        display_phone_number: "+55 11 98888-7777",
      });

      expect(await sut.saveInternal("gone", null, now)).toBe(false);
      expect(await sut.stateInternal("gone")).toBe("gone");
    });

    it("a replaced photo is recorded for deletion", async () => {
      await prisma.device.update({
        where: { id: device.deviceId },
        data: { avatar_key: `avatars/${device.deviceId}/v1` },
      });
      await sut.saveInternal(
        device.deviceId,
        {
          name: null,
          about: null,
          handle: null,
          avatarKey: `avatars/${device.deviceId}/v2`,
        },
        new Date(),
      );
      expect(
        await prisma.stored_file_deletion.findUnique({
          where: { storage_key: `avatars/${device.deviceId}/v1` },
        }),
      ).toMatchObject({ source: "device", account_id: device.accountId });
      await prisma.stored_file_deletion.deleteMany({
        where: { storage_key: { startsWith: `avatars/${device.deviceId}/` } },
      });
    });

    it("stores an uploaded photo, scoped by account, that no refresh replaces", async () => {
      const now = new Date();
      expect(
        await sut.saveUploadedAvatar(
          official.accountId,
          device.deviceId,
          `avatars/${device.deviceId}/theirs`,
          now,
        ),
      ).toBe(false);
      expect(
        await sut.saveUploadedAvatar(
          device.accountId,
          device.deviceId,
          `avatars/${device.deviceId}/mine`,
          now,
        ),
      ).toBe(true);
      expect(await row(device.deviceId)).toMatchObject({
        avatar_key: `avatars/${device.deviceId}/mine`,
        avatar_uploaded_at: now,
      });

      // The refresh saves the rest, and tells its photo was not stored.
      expect(
        await sut.saveInternal(
          device.deviceId,
          {
            name: "Loja",
            about: null,
            handle: null,
            avatarKey: `avatars/${device.deviceId}/provider`,
          },
          new Date(),
        ),
      ).toBe(false);
      expect(await row(device.deviceId)).toMatchObject({
        profile_name: "Loja",
        avatar_key: `avatars/${device.deviceId}/mine`,
      });
    });

    it("a failure ends the refresh and keeps the profile", async () => {
      await prisma.device.update({
        where: { id: device.deviceId },
        data: { profile_name: "Loja" },
      });
      await sut.request(device.accountId, device.deviceId, new Date());
      const failedAt = new Date();
      await sut.failInternal({
        queue: "device-profile-refresh",
        jobId: device.deviceId,
        key: device.deviceId,
        data: { deviceId: device.deviceId },
        work: { deviceId: device.deviceId },
        errorKind: "Error",
        errorMessage: "down",
        attempts: 3,
        failedAt,
      });
      expect(await row(device.deviceId)).toMatchObject({
        profile_name: "Loja",
        profile_requested_at: null,
        profile_checked_at: failedAt,
      });
      expect(await sut.reopenInternal(device.deviceId, new Date())).toBe(true);
      expect(await sut.stateInternal(device.deviceId)).toBe("pending");
      expect(await sut.reopenInternal("gone", new Date())).toBe(false);
      await prisma.queue_dead_letter.deleteMany({
        where: { queue: "device-profile-refresh", job_id: device.deviceId },
      });
    });
  },
);
