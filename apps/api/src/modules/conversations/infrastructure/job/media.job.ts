import { container } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import {
  FetchAvatarUseCase,
  StoreMessageMediaUseCase,
} from "@modules/conversations/application/use-case/media";
import type { IMessageMediaRepository } from "@modules/conversations/domain/repository/message-media-repository.interface";
import {
  AVATAR_FETCH_QUEUE,
  type AvatarWork,
  MEDIA_STORE_QUEUE,
  type MediaStoreWork,
} from "@modules/conversations/domain/value-object/media-queues";
import type {
  IQueueProvider,
  WorkSource,
} from "@shared/provider/queue-provider.interface";
import type { IStorageProvider } from "@shared/provider/storage-provider.interface";

/** How long a file waits before the sweep announces it again. */
const OVERDUE_MS = 5 * 60 * 1000;
/** A photo is checked again after this, so a new one shows up. */
const AVATAR_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

const before = (now: Date, ms: number): Date => new Date(now.getTime() - ms);

/** Without a storage nothing is copied: the files are read live, and wait. */
export function registerMediaQueues(queues: IQueueProvider): void {
  const media = container.resolve<IMessageMediaRepository>(
    DI_TOKENS.MessageMediaRepository,
  );
  const storage = container.resolve<IStorageProvider>(
    DI_TOKENS.StorageProvider,
  );

  const files: WorkSource<MediaStoreWork> = {
    claimPending: async (now, limit) =>
      storage.isConfigured()
        ? (
            await media.claimPendingInternal(
              before(now, OVERDUE_MS),
              now,
              limit,
            )
          ).map(({ mediaId, since }) => ({ data: { mediaId }, since }))
        : [],
    fail: (failure) => media.failInternal(failure),
    reopen: ({ mediaId }) => media.reopenInternal(mediaId),
    stateOf: ({ mediaId }) => media.stateInternal(mediaId),
  };
  queues.register(
    MEDIA_STORE_QUEUE,
    ({ data }) =>
      container.resolve(StoreMessageMediaUseCase).execute(data.mediaId),
    files,
  );

  const photos: WorkSource<AvatarWork> = {
    claimPending: async (now, limit) => {
      if (!storage.isConfigured()) return [];
      const types = container.resolve(ChannelRegistry).withAvatars();
      return (
        await media.claimAvatarChecksInternal(
          types,
          before(now, AVATAR_INTERVAL_MS),
          now,
          limit,
        )
      ).map((chatId) => ({ data: { chatId }, since: null }));
    },
    fail: (failure) => media.failAvatarInternal(failure),
    reopen: ({ chatId }) => media.chatExistsInternal(chatId),
    stateOf: async ({ chatId }) =>
      (await media.chatExistsInternal(chatId)) ? "done" : "gone",
  };
  queues.register(
    AVATAR_FETCH_QUEUE,
    ({ data }) => container.resolve(FetchAvatarUseCase).execute(data.chatId),
    photos,
  );
}
