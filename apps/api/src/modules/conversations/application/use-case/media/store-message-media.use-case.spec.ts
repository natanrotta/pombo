import { Readable } from "node:stream";
import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import type { IChannel } from "@modules/conversations/domain/provider/channel.interface";
import { MAX_STORED_MEDIA_BYTES } from "@modules/conversations/domain/value-object/media-file";
import {
  makeMessageMedia,
  mockMessageMediaRepository,
} from "@modules/conversations/test/mock-message-media.repository";
import { GoneError, ServiceUnavailableError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockStorageProvider } from "@test/mocks";
import { StoreMessageMediaUseCase } from "./store-message-media.use-case";

describe("StoreMessageMediaUseCase", () => {
  let media: ReturnType<typeof mockMessageMediaRepository>;
  let storage: ReturnType<typeof mockStorageProvider>;
  let download: ReturnType<typeof vi.fn>;
  let sut: StoreMessageMediaUseCase;

  beforeEach(() => {
    media = mockMessageMediaRepository();
    storage = mockStorageProvider();
    download = vi.fn().mockResolvedValue({
      body: Readable.from([Buffer.from("jpeg")]),
      mimeType: "image/jpeg",
      fileName: null,
    });
    const channel = {
      type: "WHATSAPP",
      downloadMedia: download,
    } as unknown as IChannel;
    sut = new StoreMessageMediaUseCase(
      media,
      new ChannelRegistry([channel]),
      storage,
    );
    media.findInternal.mockResolvedValue(makeMessageMedia());
  });

  it("copies the file to the storage, by account and device", async () => {
    await sut.execute("message-1");
    expect(download).toHaveBeenCalledWith("account-1", "device-1", "message-1");
    expect(storage.upload).toHaveBeenCalledWith(
      Buffer.from("jpeg"),
      "media/account-1/device-1/message-1",
      "image/jpeg",
    );
    expect(media.markStoredInternal).toHaveBeenCalledWith("message-1", {
      storageKey: "media/account-1/device-1/message-1",
      sizeBytes: 4,
      mimeType: "image/jpeg",
    });
    expect(storage.delete).not.toHaveBeenCalled();
  });

  it("a message deleted while uploading lets its file go", async () => {
    media.markStoredInternal.mockResolvedValueOnce(false);
    await sut.execute("message-1");
    expect(storage.delete).toHaveBeenCalledExactlyOnceWith(
      "media/account-1/device-1/message-1",
    );
  });

  it("does nothing for one that is no longer pending, or gone", async () => {
    media.findInternal.mockResolvedValueOnce(
      makeMessageMedia({ status: "stored" }),
    );
    await sut.execute("message-1");
    media.findInternal.mockResolvedValueOnce(null);
    await sut.execute("message-1");
    expect(download).not.toHaveBeenCalled();
  });

  it("a file the channel no longer has is unavailable", async () => {
    download.mockRejectedValue(
      new GoneError("gone", undefined, ErrorCodes.MEDIA_UNAVAILABLE),
    );
    await sut.execute("message-1");
    expect(media.settleInternal).toHaveBeenCalledWith(
      "message-1",
      "UNAVAILABLE",
    );
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it("any other failure is thrown, so the media loop tries again", async () => {
    download.mockRejectedValue(new ServiceUnavailableError("offline"));
    await expect(sut.execute("message-1")).rejects.toThrow("offline");
    expect(media.settleInternal).not.toHaveBeenCalled();
  });

  it("a file too large is left in its channel", async () => {
    download.mockResolvedValue({
      body: Readable.from([Buffer.alloc(MAX_STORED_MEDIA_BYTES + 1)]),
      mimeType: "video/mp4",
      fileName: null,
    });
    await sut.execute("message-1");
    expect(media.settleInternal).toHaveBeenCalledWith(
      "message-1",
      "NOT_STORED",
    );
    expect(storage.upload).not.toHaveBeenCalled();
  });
});
