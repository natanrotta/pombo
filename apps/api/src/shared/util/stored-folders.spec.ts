import { mockLoggerProvider, mockStorageProvider } from "@test/mocks";
import { deleteDeviceFiles, deviceFolders } from "./stored-folders";

describe("deleteDeviceFiles", () => {
  it("deletes the folders of the device, and only those", async () => {
    const storage = mockStorageProvider();
    storage.deletePrefix.mockResolvedValue(3);

    await deleteDeviceFiles(storage, mockLoggerProvider(), "acc-1", "dev-1");

    expect(storage.deletePrefix.mock.calls).toEqual([
      ["media/acc-1/dev-1/"],
      ["avatars/acc-1/dev-1/"],
    ]);
    expect(deviceFolders("acc-1", "dev-1")).toEqual([
      "media/acc-1/dev-1/",
      "avatars/acc-1/dev-1/",
    ]);
  });

  it("does nothing without a storage", async () => {
    const storage = mockStorageProvider();
    storage.isConfigured.mockReturnValue(false);

    await deleteDeviceFiles(storage, mockLoggerProvider(), "acc-1", "dev-1");

    expect(storage.deletePrefix).not.toHaveBeenCalled();
  });

  it("goes on, and never throws, when a folder cannot be deleted", async () => {
    const storage = mockStorageProvider();
    const logger = mockLoggerProvider();
    storage.deletePrefix
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce(1);

    await expect(
      deleteDeviceFiles(storage, logger, "acc-1", "dev-1"),
    ).resolves.toBeUndefined();

    expect(storage.deletePrefix).toHaveBeenCalledTimes(2);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});
