import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { mockDeviceProfilesRepository } from "@modules/devices/test/mock-device-profiles.repository";
import { BadRequestError, InternalError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockLoggerProvider, mockStorageProvider } from "@test/mocks";
import {
  MAX_UPLOADED_DEVICE_AVATAR_BYTES,
  UploadDeviceAvatarUseCase,
} from "./upload-device-avatar.use-case";

const image = (
  mimetype = "image/png",
  size = 4,
  originalname = "../../evil.svg",
): Express.Multer.File =>
  ({
    mimetype,
    size,
    originalname,
    buffer: Buffer.alloc(Math.min(size, 16)),
  }) as Express.Multer.File;

describe("UploadDeviceAvatarUseCase", () => {
  function setup() {
    const devices = new InMemoryDevicesRepository();
    const profiles = mockDeviceProfilesRepository();
    const storage = mockStorageProvider();
    const logger = mockLoggerProvider();
    const sut = new UploadDeviceAvatarUseCase(
      devices,
      profiles,
      storage,
      logger,
    );
    return { devices, profiles, storage, sut };
  }

  it("stores the photo under a new key and returns the device", async () => {
    const { devices, profiles, storage, sut } = setup();
    const device = devices.seedOfficial({ accountId: "a" });

    const result = await sut.execute("a", device.id, image("image/webp"));

    const [data, key, type] = storage.upload.mock.calls[0]!;
    expect(data).toBeInstanceOf(Buffer);
    expect(key).toMatch(
      new RegExp(`^avatars/a/${device.id}/device/[0-9a-f-]{36}$`),
    );
    expect(key).not.toContain("evil");
    expect(type).toBe("image/webp");
    expect(profiles.saveUploadedAvatar).toHaveBeenCalledWith(
      "a",
      device.id,
      key,
      expect.any(Date),
    );
    expect(result).toMatchObject({ id: device.id, type: "WHATSAPP_OFFICIAL" });
  });

  it("deletes the file of the photo it took the place of, once the new one is saved", async () => {
    const { devices, profiles, storage, sut } = setup();
    storage.delete.mockResolvedValue(undefined);
    const device = devices.seed({ accountId: "a" });
    profiles.findAvatarKey.mockResolvedValue("avatars/a/d/device/old");

    await sut.execute("a", device.id, image());

    expect(profiles.findAvatarKey).toHaveBeenCalledWith("a", device.id);
    expect(storage.delete).toHaveBeenCalledExactlyOnceWith(
      "avatars/a/d/device/old",
    );
    expect(storage.delete.mock.invocationCallOrder[0]).toBeGreaterThan(
      profiles.saveUploadedAvatar.mock.invocationCallOrder[0]!,
    );
  });

  it("a first photo replaces none, and an old file that cannot be deleted does not fail the upload", async () => {
    const { devices, profiles, storage, sut } = setup();
    const device = devices.seed({ accountId: "a" });
    await sut.execute("a", device.id, image());
    expect(storage.delete).not.toHaveBeenCalled();

    profiles.findAvatarKey.mockResolvedValue("avatars/a/d/device/old");
    storage.delete.mockRejectedValue(new Error("s3 down"));
    await expect(sut.execute("a", device.id, image())).resolves.toMatchObject({
      id: device.id,
    });
  });

  it("keeps the old photo's file when the new one was not saved", async () => {
    const { devices, profiles, storage, sut } = setup();
    storage.delete.mockResolvedValue(undefined);
    const device = devices.seed({ accountId: "a" });
    profiles.findAvatarKey.mockResolvedValue("avatars/a/d/device/old");
    profiles.saveUploadedAvatar.mockResolvedValue(false);

    await expect(sut.execute("a", device.id, image())).rejects.toBeInstanceOf(
      NotFoundError,
    );
    const [, key] = storage.upload.mock.calls[0]!;
    expect(storage.delete.mock.calls).toEqual([[key]]);
  });

  it("gives every upload its own key, so the address of the photo changes", async () => {
    const { devices, storage, sut } = setup();
    const device = devices.seed({ accountId: "a" });
    await sut.execute("a", device.id, image());
    await sut.execute("a", device.id, image("image/jpeg"));
    const [first, second] = storage.upload.mock.calls.map(([, key]) => key);
    expect(first).not.toBe(second);
  });

  it.each([
    ["no file", undefined, ErrorCodes.FILE_REQUIRED],
    ["an empty file", image("image/png", 0), ErrorCodes.FILE_REQUIRED],
    ["a GIF", image("image/gif"), ErrorCodes.FILE_INVALID_TYPE],
    ["an SVG", image("image/svg+xml"), ErrorCodes.FILE_INVALID_TYPE],
    [
      "a photo over 2 MB",
      image("image/jpeg", MAX_UPLOADED_DEVICE_AVATAR_BYTES + 1),
      ErrorCodes.MEDIA_TOO_LARGE,
    ],
  ])("refuses %s", async (_case, file, code) => {
    const { devices, storage, profiles, sut } = setup();
    const device = devices.seed({ accountId: "a" });
    const error = await sut.execute("a", device.id, file).catch((e) => e);
    expect(error).toBeInstanceOf(BadRequestError);
    expect(error.code).toBe(code);
    expect(storage.upload).not.toHaveBeenCalled();
    expect(profiles.saveUploadedAvatar).not.toHaveBeenCalled();
  });

  it("accepts a photo of exactly 2 MB", async () => {
    const { devices, sut } = setup();
    const device = devices.seed({ accountId: "a" });
    await expect(
      sut.execute(
        "a",
        device.id,
        image("image/png", MAX_UPLOADED_DEVICE_AVATAR_BYTES),
      ),
    ).resolves.toMatchObject({ id: device.id });
  });

  it("answers DEVICE_NOT_FOUND for a device of another account, storing nothing", async () => {
    const { devices, storage, profiles, sut } = setup();
    const device = devices.seed({ accountId: "b" });
    const error = await sut.execute("a", device.id, image()).catch((e) => e);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.code).toBe(ErrorCodes.DEVICE_NOT_FOUND);
    expect(storage.upload).not.toHaveBeenCalled();
    expect(profiles.saveUploadedAvatar).not.toHaveBeenCalled();
  });

  it("deletes the stored file when the device went away meanwhile", async () => {
    const { devices, storage, profiles, sut } = setup();
    const device = devices.seed({ accountId: "a" });
    profiles.saveUploadedAvatar.mockResolvedValue(false);
    const error = await sut.execute("a", device.id, image()).catch((e) => e);
    expect(error.code).toBe(ErrorCodes.DEVICE_NOT_FOUND);
    const [, key] = storage.upload.mock.calls[0]!;
    expect(storage.delete).toHaveBeenCalledWith(key);
  });

  it("fails as the user's own photo does when the storage refuses it", async () => {
    const { devices, storage, profiles, sut } = setup();
    const device = devices.seed({ accountId: "a" });
    storage.upload.mockRejectedValue(
      new InternalError(
        "Failed to upload file",
        undefined,
        ErrorCodes.FILE_UPLOAD_FAILED,
      ),
    );
    await expect(sut.execute("a", device.id, image())).rejects.toMatchObject({
      code: ErrorCodes.FILE_UPLOAD_FAILED,
    });
    expect(profiles.saveUploadedAvatar).not.toHaveBeenCalled();
  });
});
