import { DI_TOKENS } from "@core/container/tokens";
import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import {
  FetchAvatarUseCase,
  StoreMessageMediaUseCase,
} from "@modules/conversations/application/use-case/media";
import { mockMessageMediaRepository } from "@modules/conversations/test/mock-message-media.repository";
import { mockStorageProvider } from "@test/mocks";
import {
  AVATAR_BATCH,
  MEDIA_STORE_ATTEMPTS,
  mediaRetryAt,
  runMediaStore,
} from "./media.job";

const registry = vi.hoisted(() => new Map<unknown, unknown>());
vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: (token: unknown) => registry.get(token) },
}));

describe("the media loop", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  const store = { execute: vi.fn() };
  const fetchAvatar = { execute: vi.fn() };
  let media: ReturnType<typeof mockMessageMediaRepository>;
  let storage: ReturnType<typeof mockStorageProvider>;

  beforeEach(() => {
    media = mockMessageMediaRepository();
    storage = mockStorageProvider();
    registry
      .set(DI_TOKENS.MessageMediaRepository, media)
      .set(DI_TOKENS.StorageProvider, storage)
      .set(ChannelRegistry, { withAvatars: () => ["INSTAGRAM"] })
      .set(StoreMessageMediaUseCase, store)
      .set(FetchAvatarUseCase, fetchAvatar);
    store.execute.mockReset().mockResolvedValue(undefined);
    fetchAvatar.execute.mockReset().mockResolvedValue(undefined);
    media.claimAvatarChecksInternal.mockResolvedValue([]);
  });

  describe("a round of the loop", () => {
    beforeEach(() => vi.useFakeTimers({ now }));
    afterEach(() => vi.useRealTimers());

    it("copies the files that wait, a few at once, with the next try as their lease", async () => {
      media.claimPendingInternal.mockResolvedValue([
        { messageId: "m-1", attempts: 1 },
        { messageId: "m-2", attempts: 3 },
      ]);
      await runMediaStore();
      expect(media.claimPendingInternal).toHaveBeenCalledExactlyOnceWith(
        now,
        4,
        expect.any(Function),
      );
      expect(store.execute.mock.calls).toEqual([["m-1"], ["m-2"]]);
      expect(media.settleInternal).not.toHaveBeenCalled();
    });

    it.each([
      [1, 1],
      [2, 2],
      [3, 4],
      [4, 8],
      [5, 16],
      [9, 16],
    ])("after the try %i, a file waits %i minutes", (attempts, minutes) => {
      expect(mediaRetryAt(now)(attempts)).toEqual(
        new Date(now.getTime() + minutes * 60_000),
      );
    });

    it("a file that fails is left to its next try, and does not stop the others", async () => {
      media.claimPendingInternal.mockResolvedValue([
        { messageId: "m-1", attempts: MEDIA_STORE_ATTEMPTS - 1 },
        { messageId: "m-2", attempts: 1 },
      ]);
      store.execute.mockRejectedValueOnce(new Error("offline"));
      await expect(runMediaStore()).resolves.toBeUndefined();
      expect(store.execute).toHaveBeenCalledTimes(2);
      expect(media.settleInternal).not.toHaveBeenCalled();
    });

    it("gives up on the last try: the file is read live while it lasts", async () => {
      media.claimPendingInternal.mockResolvedValue([
        { messageId: "m-1", attempts: MEDIA_STORE_ATTEMPTS },
      ]);
      store.execute.mockRejectedValue(new Error("offline"));
      await runMediaStore();
      expect(media.settleInternal).toHaveBeenCalledExactlyOnceWith(
        "m-1",
        "FAILED",
      );
    });

    it("deletes the files of the messages that were deleted, before copying", async () => {
      media.releaseDeletedInternal.mockResolvedValue([
        "media/a/d/1",
        "media/a/d/2",
      ]);
      storage.delete
        .mockRejectedValueOnce(new Error("s3 down"))
        .mockResolvedValue(undefined);
      await runMediaStore();
      expect(media.releaseDeletedInternal).toHaveBeenCalledExactlyOnceWith(100);
      expect(storage.delete.mock.calls).toEqual([
        ["media/a/d/1"],
        ["media/a/d/2"],
      ]);
      expect(media.claimPendingInternal).toHaveBeenCalledOnce();
    });

    it("without a storage, does nothing: the files are read live, and wait", async () => {
      storage.isConfigured.mockReturnValue(false);
      await runMediaStore();
      expect(media.releaseDeletedInternal).not.toHaveBeenCalled();
      expect(media.claimPendingInternal).not.toHaveBeenCalled();
    });
  });

  describe("the photos of the chats", () => {
    beforeEach(() => vi.useFakeTimers({ now }));
    afterEach(() => vi.useRealTimers());

    it("fetches a few of the channels that have them, weekly", async () => {
      media.claimAvatarChecksInternal.mockResolvedValue(["c-1", "c-2"]);
      await runMediaStore();
      expect(media.claimAvatarChecksInternal).toHaveBeenCalledExactlyOnceWith(
        ["INSTAGRAM"],
        new Date("2026-11-26T12:00:00Z"),
        now,
        AVATAR_BATCH,
      );
      expect(fetchAvatar.execute.mock.calls).toEqual([["c-1"], ["c-2"]]);
    });

    it("one that fails waits for its next week, and does not stop the others", async () => {
      media.claimAvatarChecksInternal.mockResolvedValue(["c-1", "c-2"]);
      fetchAvatar.execute.mockRejectedValueOnce(new Error("offline"));
      await expect(runMediaStore()).resolves.toBeUndefined();
      expect(fetchAvatar.execute).toHaveBeenCalledTimes(2);
    });

    it("without a storage, no photo is claimed", async () => {
      storage.isConfigured.mockReturnValue(false);
      await runMediaStore();
      expect(media.claimAvatarChecksInternal).not.toHaveBeenCalled();
    });
  });
});
