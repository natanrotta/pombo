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
    storage.delete.mockResolvedValue(undefined);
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
    expect(storage.delete).not.toHaveBeenCalled();
  });

  it("deletes the photo it replaced, after the chat has the new one", async () => {
    fetchAvatar.mockResolvedValue(photo("image/jpeg"));
    media.setAvatarInternal.mockResolvedValueOnce({
      saved: true,
      replaced: "avatars/a/d/c/old",
    });
    await sut.execute("c");
    expect(storage.delete).toHaveBeenCalledExactlyOnceWith("avatars/a/d/c/old");
    expect(storage.delete.mock.invocationCallOrder[0]).toBeGreaterThan(
      media.setAvatarInternal.mock.invocationCallOrder[0]!,
    );
  });

  it("a photo that was removed takes its file with it", async () => {
    fetchAvatar.mockResolvedValue(null);
    media.setAvatarInternal.mockResolvedValueOnce({
      saved: true,
      replaced: "avatars/a/d/c/old",
    });
    await sut.execute("c");
    expect(storage.delete).toHaveBeenCalledExactlyOnceWith("avatars/a/d/c/old");
  });

  it("a file that cannot be deleted does not fail the check", async () => {
    fetchAvatar.mockResolvedValue(null);
    media.setAvatarInternal.mockResolvedValueOnce({
      saved: true,
      replaced: "avatars/a/d/c/old",
    });
    storage.delete.mockRejectedValue(new Error("s3 down"));
    await expect(sut.execute("c")).resolves.toBeUndefined();
  });

  it("a photo with nowhere to be kept is let go", async () => {
    fetchAvatar.mockResolvedValue(photo("image/jpeg"));
    media.setAvatarInternal.mockResolvedValueOnce({
      saved: false,
      replaced: null,
    });
    await sut.execute("c");
    const key = storage.upload.mock.calls[0]![1];
    expect(storage.delete).toHaveBeenCalledExactlyOnceWith(key);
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
