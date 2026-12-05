import type { DeviceType } from "@pingo/shared-types";
import type { IDeviceProfileSource } from "@modules/devices/domain/provider/device-profile-source.interface";
import type { FetchedDeviceProfile } from "@modules/devices/domain/value-object/device-profile";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { mockDeviceProfilesRepository } from "@modules/devices/test/mock-device-profiles.repository";
import { mockStorageProvider } from "@test/mocks";
import {
  MAX_DEVICE_AVATAR_BYTES,
  RefreshDeviceProfileUseCase,
} from "./refresh-device-profile.use-case";

const PROFILE: FetchedDeviceProfile = {
  name: "Loja",
  about: "Doces",
  handle: "5511988887777",
  photo: { data: Buffer.from("jpeg"), mimeType: "image/jpeg" },
};

describe("RefreshDeviceProfileUseCase", () => {
  function setup(answer: FetchedDeviceProfile | null = PROFILE) {
    const devices = new InMemoryDevicesRepository();
    const profiles = mockDeviceProfilesRepository();
    const storage = mockStorageProvider();
    const source = (type: DeviceType) => ({
      type,
      fetchProfile: vi
        .fn<IDeviceProfileSource["fetchProfile"]>()
        .mockResolvedValue(answer),
    });
    const sources = [
      source("WHATSAPP"),
      source("WHATSAPP_OFFICIAL"),
      source("INSTAGRAM"),
    ];
    const sut = new RefreshDeviceProfileUseCase(
      devices,
      profiles,
      sources,
      storage,
    );
    return { devices, profiles, storage, sources, sut };
  }

  it("asks the source of the device's type and stores a new photo", async () => {
    const { devices, profiles, storage, sources, sut } = setup();
    const device = devices.seedOfficial({ accountId: "a" });

    await sut.execute({ deviceId: device.id });

    expect(sources[0]!.fetchProfile).not.toHaveBeenCalled();
    expect(sources[1]!.fetchProfile).toHaveBeenCalledWith(device);
    const [data, key, type] = storage.upload.mock.calls[0]!;
    expect(data).toEqual(Buffer.from("jpeg"));
    expect(key).toMatch(
      new RegExp(`^avatars/a/${device.id}/device/[0-9a-f-]{36}$`),
    );
    expect(type).toBe("image/jpeg");
    expect(profiles.saveInternal).toHaveBeenCalledWith(
      device.id,
      { name: "Loja", about: "Doces", handle: "5511988887777", avatarKey: key },
      expect.any(Date),
    );
  });

  it.each([
    ["no photo", null],
    [
      "not an image",
      { data: Buffer.from("<svg/>"), mimeType: "image/svg+xml" },
    ],
    [
      "a photo too large",
      {
        data: Buffer.alloc(MAX_DEVICE_AVATAR_BYTES + 1),
        mimeType: "image/png",
      },
    ],
  ])("clears the photo for %s", async (_case, photo) => {
    const { devices, profiles, storage, sut } = setup({ ...PROFILE, photo });
    const device = devices.seed({ accountId: "a" });
    await sut.execute({ deviceId: device.id });
    expect(storage.upload).not.toHaveBeenCalled();
    expect(profiles.saveInternal.mock.calls[0]![1]).toMatchObject({
      avatarKey: null,
    });
  });

  it("keeps the photo as it was without a storage, and saves the rest", async () => {
    const { devices, profiles, storage, sut } = setup();
    storage.isConfigured.mockReturnValue(false);
    const device = devices.seedInstagram({ accountId: "a" });
    await sut.execute({ deviceId: device.id });
    expect(storage.upload).not.toHaveBeenCalled();
    expect(profiles.saveInternal.mock.calls[0]![1]).toEqual({
      name: "Loja",
      about: "Doces",
      handle: "5511988887777",
      avatarKey: undefined,
    });
  });

  it("keeps a photo the user uploaded, and saves the rest", async () => {
    const { devices, profiles, storage, sut } = setup();
    const device = devices.seed({
      accountId: "a",
      profile: {
        avatarKey: "avatars/a/d/device/mine",
        avatarUploadedAt: new Date("2026-12-01T10:00:00Z"),
        name: null,
        about: null,
        requestedAt: new Date(),
        checkedAt: null,
      },
    });
    await sut.execute({ deviceId: device.id });
    expect(storage.upload).not.toHaveBeenCalled();
    expect(profiles.saveInternal.mock.calls[0]![1]).toEqual({
      name: "Loja",
      about: "Doces",
      handle: "5511988887777",
      avatarKey: undefined,
    });
    expect(storage.delete).not.toHaveBeenCalled();
  });

  describe("a device that already had a photo from its provider", () => {
    const OLD = "avatars/a/d/device/old";
    const withPhoto = (devices: InMemoryDevicesRepository) =>
      devices.seed({
        accountId: "a",
        profile: {
          avatarKey: OLD,
          avatarUploadedAt: null,
          name: null,
          about: null,
          requestedAt: new Date(),
          checkedAt: null,
        },
      });

    it("deletes the file that the new photo took the place of, after it is saved", async () => {
      const { devices, profiles, storage, sut } = setup();
      storage.delete.mockResolvedValue(undefined);
      const device = withPhoto(devices);
      await sut.execute({ deviceId: device.id });
      expect(storage.delete).toHaveBeenCalledExactlyOnceWith(OLD);
      expect(storage.delete.mock.invocationCallOrder[0]).toBeGreaterThan(
        profiles.saveInternal.mock.invocationCallOrder[0]!,
      );
    });

    it("deletes it when the provider has no photo any more", async () => {
      const { devices, storage, sut } = setup({ ...PROFILE, photo: null });
      storage.delete.mockResolvedValue(undefined);
      const device = withPhoto(devices);
      await sut.execute({ deviceId: device.id });
      expect(storage.delete).toHaveBeenCalledExactlyOnceWith(OLD);
    });

    it("keeps it when nothing was saved: only the new file goes", async () => {
      const { devices, profiles, storage, sut } = setup();
      storage.delete.mockResolvedValue(undefined);
      const device = withPhoto(devices);
      profiles.saveInternal.mockResolvedValue(false);
      await sut.execute({ deviceId: device.id });
      const [, key] = storage.upload.mock.calls[0]!;
      expect(storage.delete.mock.calls).toEqual([[key]]);
    });

    it("keeps it without a storage, which leaves the photo as it was", async () => {
      const { devices, storage, sut } = setup();
      storage.isConfigured.mockReturnValue(false);
      const device = withPhoto(devices);
      await sut.execute({ deviceId: device.id });
      expect(storage.delete).not.toHaveBeenCalled();
    });

    it("a file that cannot be deleted does not fail the refresh", async () => {
      const { devices, storage, sut } = setup();
      storage.delete.mockRejectedValue(new Error("s3 down"));
      const device = withPhoto(devices);
      await expect(
        sut.execute({ deviceId: device.id }),
      ).resolves.toBeUndefined();
    });
  });

  it("only ends the refresh when the provider has nothing to say now", async () => {
    const { devices, profiles, storage, sut } = setup(null);
    const device = devices.seed({ accountId: "a" });
    await sut.execute({ deviceId: device.id });
    expect(storage.upload).not.toHaveBeenCalled();
    expect(profiles.saveInternal).toHaveBeenCalledWith(
      device.id,
      null,
      expect.any(Date),
    );
  });

  it("deletes the photo of a device that went away meanwhile", async () => {
    const { devices, profiles, storage, sut } = setup();
    const device = devices.seed({ accountId: "a" });
    profiles.saveInternal.mockResolvedValue(false);
    await sut.execute({ deviceId: device.id });
    const [, key] = storage.upload.mock.calls[0]!;
    expect(storage.delete).toHaveBeenCalledWith(key);
  });

  it("does nothing for a device that is gone, and lets an error reach the queue", async () => {
    const { devices, profiles, sources, sut } = setup();
    await sut.execute({ deviceId: "gone" });
    expect(profiles.saveInternal).not.toHaveBeenCalled();

    const device = devices.seed({ accountId: "a" });
    sources[0]!.fetchProfile.mockRejectedValue(new Error("down"));
    await expect(sut.execute({ deviceId: device.id })).rejects.toThrow("down");
    expect(profiles.saveInternal).not.toHaveBeenCalled();
  });
});
