import { Readable } from "node:stream";
import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import type { IChannel } from "@modules/conversations/domain/provider/channel.interface";
import { mockMessageMediaRepository } from "@modules/conversations/test/mock-message-media.repository";
import { mockStorageProvider } from "@test/mocks";
import { FetchAvatarUseCase } from "./fetch-avatar.use-case";

describe("FetchAvatarUseCase", () => {
  const target = {
    accountId: "a",
    deviceId: "d",
    deviceType: "INSTAGRAM" as const,
    chatId: "c",
    isGroup: false,
    jid: null,
    phone: null,
    igsid: "1",
    username: "ana",
  };
  let media: ReturnType<typeof mockMessageMediaRepository>;
  let storage: ReturnType<typeof mockStorageProvider>;
  let fetchAvatar: ReturnType<typeof vi.fn>;
  let sut: FetchAvatarUseCase;

  const photo = (mimeType: string) => ({
    body: Readable.from([Buffer.from("img")]),
    mimeType,
    fileName: null,
  });

  beforeEach(() => {
    media = mockMessageMediaRepository();
    storage = mockStorageProvider();
    fetchAvatar = vi.fn();
    const channels = new ChannelRegistry([
      { type: "INSTAGRAM", fetchAvatar } as unknown as IChannel,
      { type: "WHATSAPP" } as unknown as IChannel,
    ]);
    sut = new FetchAvatarUseCase(media, channels, storage);
    media.avatarTargetInternal.mockResolvedValue(target);
  });

  it("copies a new photo under a new key", async () => {
    fetchAvatar.mockResolvedValue(photo("image/jpeg"));
    await sut.execute("c");
    expect(fetchAvatar).toHaveBeenCalledWith(target);
    const [data, key, type] = storage.upload.mock.calls[0]!;
    expect([data, type]).toEqual([Buffer.from("img"), "image/jpeg"]);
    expect(key).toMatch(/^avatars\/a\/d\/c\/[0-9a-f-]{36}$/);
    expect(media.setAvatarInternal).toHaveBeenCalledWith(
      "c",
      key,
      expect.any(Date),
    );
    expect(media.forgetInternal).not.toHaveBeenCalled();
  });

  it("a photo with nowhere to be kept is let go", async () => {
    fetchAvatar.mockResolvedValue(photo("image/jpeg"));
    media.setAvatarInternal.mockResolvedValueOnce(false);
    await sut.execute("c");
    const key = storage.upload.mock.calls[0]![1];
    expect(media.forgetInternal).toHaveBeenCalledWith({
      storageKey: key,
      accountId: "a",
      source: "chat",
    });
  });

  it("no photo, or one that is not an image, clears it", async () => {
    fetchAvatar.mockResolvedValueOnce(null);
    await sut.execute("c");
    fetchAvatar.mockResolvedValueOnce(photo("image/svg+xml"));
    await sut.execute("c");
    expect(storage.upload).not.toHaveBeenCalled();
    expect(media.setAvatarInternal).toHaveBeenCalledTimes(2);
    expect(media.setAvatarInternal).toHaveBeenLastCalledWith(
      "c",
      null,
      expect.any(Date),
    );
  });

  it("does nothing for a channel without photos, or a chat that is gone", async () => {
    media.avatarTargetInternal.mockResolvedValueOnce({
      ...target,
      deviceType: "WHATSAPP",
    });
    await sut.execute("c");
    media.avatarTargetInternal.mockResolvedValueOnce(null);
    await sut.execute("c");
    expect(media.setAvatarInternal).not.toHaveBeenCalled();
  });
});
