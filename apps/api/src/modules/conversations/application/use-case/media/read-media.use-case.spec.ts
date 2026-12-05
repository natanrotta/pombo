import { Readable } from "node:stream";
import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import type { IChannel } from "@modules/conversations/domain/provider/channel.interface";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import {
  makeMessageMedia,
  mockMessageMediaRepository,
} from "@modules/conversations/test/mock-message-media.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockStorageProvider } from "@test/mocks";
import { InMemoryCacheProvider } from "@test/mocks/in-memory-cache.provider";
import { ReadMediaUseCase } from "./read-media.use-case";

describe("ReadMediaUseCase", () => {
  let media: ReturnType<typeof mockMessageMediaRepository>;
  let storage: ReturnType<typeof mockStorageProvider>;
  let conversations: InMemoryConversationsRepository;
  let download: ReturnType<typeof vi.fn>;
  let cache: InMemoryCacheProvider;
  let sut: ReadMediaUseCase;
  let messageId: string;

  beforeEach(() => {
    media = mockMessageMediaRepository();
    storage = mockStorageProvider();
    storage.getSignedUrl.mockResolvedValue("https://storage/signed");
    conversations = new InMemoryConversationsRepository();
    messageId = conversations.addMessage({
      deviceId: "device-1",
      chatJid: "ana@lid",
      hasMedia: true,
      content: { media: { mimeType: "application/pdf", fileName: "a.pdf" } },
    }).id;
    download = vi.fn().mockResolvedValue({
      body: Readable.from(["live"]),
      mimeType: "application/pdf",
      fileName: null,
    });
    cache = new InMemoryCacheProvider();
    sut = new ReadMediaUseCase(
      media,
      conversations,
      new ChannelRegistry([
        { type: "WHATSAPP", downloadMedia: download } as unknown as IChannel,
      ]),
      storage,
      cache,
    );
  });

  it("a stored file is a short link that downloads an untrusted type", async () => {
    media.find.mockResolvedValue(
      makeMessageMedia({
        messageId,
        status: "stored",
        storageKey: "media/k",
        mimeType: "application/pdf",
      }),
    );
    expect(await sut.execute("account-1", "message-1")).toEqual({
      kind: "link",
      url: "https://storage/signed",
    });
    expect(media.find).toHaveBeenCalledWith("account-1", "message-1");
    expect(storage.getSignedUrl).toHaveBeenCalledWith("media/k", 300, {
      disposition: "attachment",
      contentType: "application/octet-stream",
      fileName: "a.pdf",
    });
    expect(download).not.toHaveBeenCalled();
  });

  it("an image is shown as itself", async () => {
    media.find.mockResolvedValue(
      makeMessageMedia({
        messageId,
        status: "stored",
        storageKey: "media/k",
        mimeType: "image/jpeg",
      }),
    );
    await sut.execute("account-1", "message-1");
    expect(storage.getSignedUrl).toHaveBeenCalledWith(
      "media/k",
      300,
      expect.objectContaining({
        disposition: "inline",
        contentType: "image/jpeg",
      }),
    );
  });

  it("the file of a deleted message is gone", async () => {
    const deleted = conversations.addMessage({
      deviceId: "device-1",
      chatJid: "ana@lid",
      hasMedia: true,
      deletedAt: new Date(),
      deletedScope: "everyone",
    }).id;
    media.find.mockResolvedValue(
      makeMessageMedia({
        messageId: deleted,
        status: "stored",
        storageKey: "media/k",
      }),
    );
    await expect(sut.execute("account-1", "message-1")).rejects.toMatchObject({
      code: ErrorCodes.MEDIA_UNAVAILABLE,
    });
    expect(storage.getSignedUrl).not.toHaveBeenCalled();
  });

  it("another account's file is not found", async () => {
    await expect(sut.execute("other", "message-1")).rejects.toMatchObject({
      code: ErrorCodes.MEDIA_NOT_FOUND,
    });
  });

  it("one not stored yet is read live from its channel", async () => {
    media.find.mockResolvedValue(makeMessageMedia({ messageId }));
    const read = await sut.execute("account-1", "message-1");
    expect(read).toMatchObject({
      kind: "file",
      mimeType: "application/pdf",
      fileName: "a.pdf",
    });
    expect(download).toHaveBeenCalledWith("account-1", "device-1", messageId);
  });

  it("one the channel no longer had is gone", async () => {
    media.find.mockResolvedValue(
      makeMessageMedia({ messageId, status: "unavailable" }),
    );
    await expect(sut.execute("account-1", "message-1")).rejects.toMatchObject({
      code: ErrorCodes.MEDIA_UNAVAILABLE,
    });
  });

  it("without a storage, even a stored one is read live", async () => {
    storage.isConfigured.mockReturnValue(false);
    media.find.mockResolvedValue(
      makeMessageMedia({ messageId, status: "stored", storageKey: "media/k" }),
    );
    expect((await sut.execute("account-1", "message-1")).kind).toBe("file");
  });

  it("by the message, a stored file comes as bytes from the storage", async () => {
    storage.getDownloadStream.mockResolvedValue(Readable.from(["stored"]));
    media.findByMessage.mockResolvedValue(
      makeMessageMedia({
        messageId,
        status: "stored",
        storageKey: "media/k",
        mimeType: "application/pdf",
      }),
    );
    const read = await sut.byMessage("account-1", "device-1", messageId);
    expect(media.findByMessage).toHaveBeenCalledWith(
      "account-1",
      "device-1",
      messageId,
    );
    expect(read).toMatchObject({ kind: "file", fileName: "a.pdf" });
    expect(storage.getDownloadStream).toHaveBeenCalledWith("media/k");
    expect(download).not.toHaveBeenCalled();
  });

  it("by the message, one without a file is not found", async () => {
    await expect(
      sut.byMessage("account-1", "device-1", messageId),
    ).rejects.toMatchObject({ code: ErrorCodes.MEDIA_NOT_FOUND });
  });

  it("the photo of a chat is a short link, and none is not found", async () => {
    media.findAvatar.mockResolvedValueOnce({
      storageKey: "avatars/k",
      checkedAt: new Date(),
    });
    expect(await sut.avatar("account-1", "chat-1")).toEqual({
      kind: "link",
      url: "https://storage/signed",
    });
    expect(media.findAvatar).toHaveBeenCalledWith("account-1", "chat-1");
    expect(storage.getSignedUrl).toHaveBeenCalledWith("avatars/k", 300, {
      disposition: "inline",
    });
    await expect(sut.avatar("account-1", "chat-2")).rejects.toMatchObject({
      code: ErrorCodes.MEDIA_NOT_FOUND,
    });
  });

  it("the photo of a chat keeps its link while it lasts; a new photo gets a new one", async () => {
    media.findAvatar.mockResolvedValue({
      storageKey: "avatars/v1",
      checkedAt: new Date(),
    });
    storage.getSignedUrl.mockResolvedValueOnce("https://storage/v1");
    await sut.avatar("account-1", "chat-1");
    expect(await sut.avatar("account-1", "chat-1")).toEqual({
      kind: "link",
      url: "https://storage/v1",
    });
    expect(storage.getSignedUrl).toHaveBeenCalledTimes(1);
    // The photo is looked up by account every time (R1).
    expect(media.findAvatar).toHaveBeenCalledTimes(2);

    media.findAvatar.mockResolvedValue({
      storageKey: "avatars/v2",
      checkedAt: new Date(),
    });
    storage.getSignedUrl.mockResolvedValueOnce("https://storage/v2");
    expect(await sut.avatar("account-1", "chat-1")).toEqual({
      kind: "link",
      url: "https://storage/v2",
    });
  });

  it("another account's chat is not found even when its photo's link is cached", async () => {
    media.findAvatar.mockResolvedValueOnce({
      storageKey: "avatars/k",
      checkedAt: new Date(),
    });
    await sut.avatar("account-1", "chat-1");
    media.findAvatar.mockResolvedValueOnce(null);
    await expect(sut.avatar("account-2", "chat-1")).rejects.toMatchObject({
      code: ErrorCodes.MEDIA_NOT_FOUND,
    });
  });
});
