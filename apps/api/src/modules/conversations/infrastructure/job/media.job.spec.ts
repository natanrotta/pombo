import { DI_TOKENS } from "@core/container/tokens";
import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import {
  AVATAR_FETCH_QUEUE,
  type AvatarWork,
  MEDIA_STORE_QUEUE,
  type MediaStoreWork,
} from "@modules/conversations/domain/value-object/media-queues";
import { mockMessageMediaRepository } from "@modules/conversations/test/mock-message-media.repository";
import type { WorkSource } from "@shared/provider/queue-provider.interface";
import { mockQueueProvider, mockStorageProvider } from "@test/mocks";
import { registerMediaQueues } from "./media.job";

const registry = vi.hoisted(() => new Map<unknown, unknown>());
vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: (token: unknown) => registry.get(token) },
}));

describe("the media queues", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  let queues: ReturnType<typeof mockQueueProvider>;
  let media: ReturnType<typeof mockMessageMediaRepository>;
  let storage: ReturnType<typeof mockStorageProvider>;

  const source = <T>(name: string) =>
    (
      queues.register.mock.calls.find(
        ([queue]) => (queue as { name: string }).name === name,
      ) as unknown as [unknown, unknown, WorkSource<T>]
    )[2];

  beforeEach(() => {
    queues = mockQueueProvider();
    media = mockMessageMediaRepository();
    storage = mockStorageProvider();
    registry
      .set(DI_TOKENS.MessageMediaRepository, media)
      .set(DI_TOKENS.StorageProvider, storage)
      .set(ChannelRegistry, { withAvatars: () => ["INSTAGRAM"] });
    registerMediaQueues(queues);
  });

  it("claims the files that wait, since they arrived", async () => {
    const since = new Date("2026-12-03T11:00:00Z");
    media.claimPendingInternal.mockResolvedValue([{ mediaId: "m", since }]);
    expect(
      await source<MediaStoreWork>(MEDIA_STORE_QUEUE.name).claimPending(now, 5),
    ).toEqual([{ data: { mediaId: "m" }, since }]);
    expect(media.claimPendingInternal).toHaveBeenCalledWith(
      new Date("2026-12-03T11:55:00Z"),
      now,
      5,
    );
  });

  it("claims the photos of the channels that have them, weekly", async () => {
    media.claimAvatarChecksInternal.mockResolvedValue(["c"]);
    expect(
      await source<AvatarWork>(AVATAR_FETCH_QUEUE.name).claimPending(now, 5),
    ).toEqual([{ data: { chatId: "c" }, since: null }]);
    expect(media.claimAvatarChecksInternal).toHaveBeenCalledWith(
      ["INSTAGRAM"],
      new Date("2026-11-26T12:00:00Z"),
      now,
      5,
    );
  });

  it("without a storage, nothing is claimed: the files are read live", async () => {
    storage.isConfigured.mockReturnValue(false);
    expect(
      await source<MediaStoreWork>(MEDIA_STORE_QUEUE.name).claimPending(now, 5),
    ).toEqual([]);
    expect(
      await source<AvatarWork>(AVATAR_FETCH_QUEUE.name).claimPending(now, 5),
    ).toEqual([]);
    expect(media.claimPendingInternal).not.toHaveBeenCalled();
  });
});
