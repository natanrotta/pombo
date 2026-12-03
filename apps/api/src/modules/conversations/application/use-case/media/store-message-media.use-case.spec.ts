import { Readable } from "node:stream";
import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import type { IChannel } from "@modules/conversations/domain/provider/channel.interface";
import { MAX_STORED_MEDIA_BYTES } from "@modules/conversations/domain/value-object/media-file";
import {
  makeMediaUpload,
  mockMediaUploadsRepository,
} from "@modules/conversations/test/mock-media-uploads.repository";
import {
  makeMessageMedia,
  mockMessageMediaRepository,
} from "@modules/conversations/test/mock-message-media.repository";
import { GoneError, ServiceUnavailableError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockStorageProvider } from "@test/mocks";
import { StoreMessageMediaUseCase } from "./store-message-media.use-case";

describe("StoreMessageMediaUseCase", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  let media: ReturnType<typeof mockMessageMediaRepository>;
  let storage: ReturnType<typeof mockStorageProvider>;
  let uploads: ReturnType<typeof mockMediaUploadsRepository>;
  let download: ReturnType<typeof vi.fn>;
  let sut: StoreMessageMediaUseCase;

  beforeEach(() => {
    vi.useFakeTimers({ now });
    media = mockMessageMediaRepository();
    storage = mockStorageProvider();
    uploads = mockMediaUploadsRepository();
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
      uploads,
    );
    media.findInternal.mockResolvedValue(makeMessageMedia());
  });
  afterEach(() => vi.useRealTimers());

  describe("sent with an upload", () => {
    beforeEach(() => {
      media.findInternal.mockResolvedValue(
        makeMessageMedia({ uploadId: "upload-1" }),
      );
    });

    it("copies the upload inside the storage, never asking the channel", async () => {
      uploads.findInternal.mockResolvedValue(
        makeMediaUpload({
          id: "upload-1",
          accountId: "account-1",
          storageKey: "uploads/account-1/upload-1",
          mimeType: "application/pdf",
          sizeBytes: 900,
        }),
      );

      await sut.execute("media-1");

      expect(storage.copy).toHaveBeenCalledWith(
        "uploads/account-1/upload-1",
        "media/account-1/device-1/media-1",
      );
      expect(download).not.toHaveBeenCalled();
      expect(media.markStoredInternal).toHaveBeenCalledWith(
        "media-1",
        {
          storageKey: "media/account-1/device-1/media-1",
          sizeBytes: 900,
          mimeType: "application/pdf",
        },
        now,
      );
    });

    it("downloads from the channel when the upload is gone", async () => {
      await sut.execute("media-1");

      expect(storage.copy).not.toHaveBeenCalled();
      expect(download).toHaveBeenCalled();
    });

    it("never copies the upload of another account", async () => {
      uploads.findInternal.mockResolvedValue(
        makeMediaUpload({ id: "upload-1", accountId: "account-2" }),
      );

      await sut.execute("media-1");

      expect(storage.copy).not.toHaveBeenCalled();
      expect(download).toHaveBeenCalled();
    });

    it("lets the copy go when the message was deleted meanwhile", async () => {
      uploads.findInternal.mockResolvedValue(
        makeMediaUpload({ id: "upload-1", accountId: "account-1" }),
      );
      media.markStoredInternal.mockResolvedValue(false);

      await sut.execute("media-1");

      expect(media.forgetInternal).toHaveBeenCalledWith({
        storageKey: "media/account-1/device-1/media-1",
        accountId: "account-1",
        source: "message_media",
      });
    });
  });

  it("copies the file to the storage, by account and device", async () => {
    await sut.execute("media-1");
    expect(download).toHaveBeenCalledWith("account-1", "device-1", "message-1");
    expect(storage.upload).toHaveBeenCalledWith(
      Buffer.from("jpeg"),
      "media/account-1/device-1/media-1",
      "image/jpeg",
    );
    expect(media.markStoredInternal).toHaveBeenCalledWith(
      "media-1",
      {
        storageKey: "media/account-1/device-1/media-1",
        sizeBytes: 4,
        mimeType: "image/jpeg",
      },
      now,
    );
    expect(media.forgetInternal).not.toHaveBeenCalled();
  });

  it("a message deleted while uploading lets its file go", async () => {
    media.markStoredInternal.mockResolvedValueOnce(false);
    await sut.execute("media-1");
    expect(media.forgetInternal).toHaveBeenCalledWith({
      storageKey: "media/account-1/device-1/media-1",
      accountId: "account-1",
      source: "message_media",
    });
  });

  it("does nothing for one that is no longer pending, or gone", async () => {
    media.findInternal.mockResolvedValueOnce(
      makeMessageMedia({ status: "stored" }),
    );
    await sut.execute("media-1");
    media.findInternal.mockResolvedValueOnce(null);
    await sut.execute("media-1");
    expect(download).not.toHaveBeenCalled();
  });

  it("a file the channel no longer has is unavailable", async () => {
    download.mockRejectedValue(
      new GoneError("gone", undefined, ErrorCodes.MEDIA_UNAVAILABLE),
    );
    await sut.execute("media-1");
    expect(media.settleInternal).toHaveBeenCalledWith("media-1", "UNAVAILABLE");
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it("any other failure is thrown, so the queue tries again", async () => {
    download.mockRejectedValue(new ServiceUnavailableError("offline"));
    await expect(sut.execute("media-1")).rejects.toThrow("offline");
    expect(media.settleInternal).not.toHaveBeenCalled();
  });

  it("a file too large is left in its channel", async () => {
    download.mockResolvedValue({
      body: Readable.from([Buffer.alloc(MAX_STORED_MEDIA_BYTES + 1)]),
      mimeType: "video/mp4",
      fileName: null,
    });
    await sut.execute("media-1");
    expect(media.settleInternal).toHaveBeenCalledWith("media-1", "NOT_STORED");
    expect(storage.upload).not.toHaveBeenCalled();
  });
});
