import { mockMessageMediaRepository } from "@modules/conversations/test/mock-message-media.repository";
import { mockLoggerProvider, mockStorageProvider } from "@test/mocks";
import { PurgeStoredFilesUseCase } from "./purge-stored-files.use-case";

describe("PurgeStoredFilesUseCase", () => {
  let media: ReturnType<typeof mockMessageMediaRepository>;
  let storage: ReturnType<typeof mockStorageProvider>;
  let sut: PurgeStoredFilesUseCase;

  beforeEach(() => {
    media = mockMessageMediaRepository();
    storage = mockStorageProvider();
    sut = new PurgeStoredFilesUseCase(media, storage, mockLoggerProvider());
    media.listDeletionsInternal.mockResolvedValueOnce([
      { id: "1", storageKey: "media/a" },
      { id: "2", storageKey: "media/b" },
    ]);
  });

  it("deletes each file and records it", async () => {
    expect(await sut.execute()).toBe(2);
    expect(storage.delete.mock.calls).toEqual([["media/a"], ["media/b"]]);
    expect(media.markDeletedInternal).toHaveBeenCalledWith(
      ["1", "2"],
      expect.any(Date),
    );
  });

  it("skips a file it cannot delete, for the next night, and goes on", async () => {
    storage.delete
      .mockRejectedValueOnce(new Error("access denied"))
      .mockResolvedValueOnce(undefined);
    expect(await sut.execute()).toBe(1);
    expect(media.markDeletedInternal).toHaveBeenCalledWith(
      ["2"],
      expect.any(Date),
    );
    expect(media.markFailedInternal).toHaveBeenCalledWith(
      ["1"],
      expect.any(Date),
    );
  });

  it("does not list again in the run the files that failed in it", async () => {
    await sut.execute();
    const [limit, failedSince] = media.listDeletionsInternal.mock.calls[0]!;
    expect(limit).toBe(500);
    expect(failedSince).toBeInstanceOf(Date);
  });

  it("stops after three failures in a row: the storage is down", async () => {
    media.listDeletionsInternal.mockReset().mockResolvedValue(
      Array.from({ length: 500 }, (_, i) => ({
        id: String(i),
        storageKey: `media/${i}`,
      })),
    );
    storage.delete.mockRejectedValue(new Error("s3 down"));
    expect(await sut.execute()).toBe(0);
    expect(storage.delete).toHaveBeenCalledTimes(3);
    expect(media.listDeletionsInternal).toHaveBeenCalledTimes(1);
    expect(media.markFailedInternal).toHaveBeenCalledWith(
      ["0", "1", "2"],
      expect.any(Date),
    );
  });

  it("without a storage, there is nothing to delete", async () => {
    storage.isConfigured.mockReturnValue(false);
    expect(await sut.execute()).toBe(0);
    expect(media.listDeletionsInternal).not.toHaveBeenCalled();
  });
});
