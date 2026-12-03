import { mockDeviceProfilesRepository } from "@modules/devices/test/mock-device-profiles.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockStorageProvider } from "@test/mocks";
import { InMemoryCacheProvider } from "@test/mocks/in-memory-cache.provider";
import { ReadDeviceAvatarUseCase } from "./read-device-avatar.use-case";

describe("ReadDeviceAvatarUseCase", () => {
  function setup() {
    const profiles = mockDeviceProfilesRepository();
    const storage = mockStorageProvider();
    const cache = new InMemoryCacheProvider();
    return {
      profiles,
      storage,
      cache,
      sut: new ReadDeviceAvatarUseCase(profiles, storage, cache),
    };
  }

  it("signs a short link to the device's photo, of the caller's account", async () => {
    const { profiles, storage, sut } = setup();
    profiles.findAvatarKey.mockResolvedValue("avatars/a/d/device/v1");
    storage.getSignedUrl.mockResolvedValue("https://storage.test/p?sig=1");

    expect(await sut.execute("a", "d")).toBe("https://storage.test/p?sig=1");
    expect(profiles.findAvatarKey).toHaveBeenCalledWith("a", "d");
    expect(storage.getSignedUrl).toHaveBeenCalledWith(
      "avatars/a/d/device/v1",
      300,
      { disposition: "inline" },
    );
  });

  it("is a 404 without a photo, for another account, or without a storage", async () => {
    const { profiles, storage, sut } = setup();
    await expect(sut.execute("a", "d")).rejects.toMatchObject({
      code: ErrorCodes.MEDIA_NOT_FOUND,
    });
    profiles.findAvatarKey.mockResolvedValue("avatars/a/d/device/v1");
    storage.isConfigured.mockReturnValue(false);
    await expect(sut.execute("a", "d")).rejects.toMatchObject({
      code: ErrorCodes.MEDIA_NOT_FOUND,
    });
    expect(storage.getSignedUrl).not.toHaveBeenCalled();
  });

  it("hands out the same link while it lasts, and a new one for a new photo", async () => {
    const { profiles, storage, sut } = setup();
    profiles.findAvatarKey.mockResolvedValue("avatars/a/d/device/v1");
    storage.getSignedUrl.mockResolvedValueOnce("https://storage.test/v1");

    expect(await sut.execute("a", "d")).toBe("https://storage.test/v1");
    expect(await sut.execute("a", "d")).toBe("https://storage.test/v1");
    expect(storage.getSignedUrl).toHaveBeenCalledTimes(1);
    // The photo is still looked up every time: a removed one is a 404.
    expect(profiles.findAvatarKey).toHaveBeenCalledTimes(2);

    profiles.findAvatarKey.mockResolvedValue("avatars/a/d/device/v2");
    storage.getSignedUrl.mockResolvedValueOnce("https://storage.test/v2");
    expect(await sut.execute("a", "d")).toBe("https://storage.test/v2");
  });
});
