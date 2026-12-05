import { container } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { logger } from "@core/http/logger";
import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import {
  FetchAvatarUseCase,
  StoreMessageMediaUseCase,
} from "@modules/conversations/application/use-case/media";
import type { IMessageMediaRepository } from "@modules/conversations/domain/repository/message-media-repository.interface";
import type { IStorageProvider } from "@shared/provider/storage-provider.interface";

/** How often the media loop looks for files to copy. */
export const MEDIA_STORE_INTERVAL_MS = 5_000;
/** A channel keeps a file for days only, so it is tried soon and a few times:
 *  after this many, the file is FAILED and is read live while it lasts. */
export const MEDIA_STORE_ATTEMPTS = 5;
/** Files copied at once by each process. */
const MEDIA_STORE_BATCH = 4;
/** Photos of chats fetched in each round, one after the other. */
export const AVATAR_BATCH = 4;
/** Messages whose files are deleted in one round. */
const RELEASE_BATCH = 100;
const MINUTE_MS = 60_000;
/** A photo is checked again after this, so a new one shows up. */
const AVATAR_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

const before = (now: Date, ms: number): Date => new Date(now.getTime() - ms);

/** When a file that was just taken may be taken again: 1, 2, 4, 8 minutes.
 *  It is also the lease of the attempt that is running, which the longest
 *  download fits in. */
export const mediaRetryAt =
  (now: Date) =>
  (attempts: number): Date =>
    new Date(now.getTime() + 2 ** Math.min(attempts - 1, 4) * MINUTE_MS);

/**
 * The media loop: every few seconds, in each process of the API, it copies to
 * the storage the files of the messages that arrived (`media_status` PENDING),
 * deletes the files of the messages that were deleted, and fetches the photos
 * of the chats that are due. The state is all in `message` and `chat`, so a
 * restart continues where it stopped, and several processes never take the
 * same file (SKIP LOCKED). Without a storage nothing is copied: the files are
 * read live, and wait.
 */
export async function runMediaStore(): Promise<void> {
  const storage = container.resolve<IStorageProvider>(
    DI_TOKENS.StorageProvider,
  );
  if (!storage.isConfigured()) return;
  const media = container.resolve<IMessageMediaRepository>(
    DI_TOKENS.MessageMediaRepository,
  );

  for (const key of await media.releaseDeletedInternal(RELEASE_BATCH)) {
    // Best-effort: the row no longer names it, so it is only unreachable.
    await storage.delete(key).catch((error: unknown) => {
      logger.warn(
        { error: error instanceof Error ? error.name : "unknown" },
        "the file of a deleted message was not deleted",
      );
    });
  }

  const now = new Date();
  const claimed = await media.claimPendingInternal(
    now,
    MEDIA_STORE_BATCH,
    mediaRetryAt(now),
  );
  await Promise.all(
    claimed.map(async ({ messageId, attempts }) => {
      try {
        await container.resolve(StoreMessageMediaUseCase).execute(messageId);
      } catch (error) {
        const isLast = attempts >= MEDIA_STORE_ATTEMPTS;
        if (isLast) await media.settleInternal(messageId, "FAILED");
        logger.warn(
          {
            messageId,
            attempts,
            gaveUp: isLast,
            error: error instanceof Error ? error.name : "unknown",
          },
          "the file of a message was not stored",
        );
      }
    }),
  );

  await fetchAvatars(media, now);
}

/**
 * The photos of the chats: a few that were never fetched, or not for a week.
 * Taking one moves its `avatar_checked_at`, so a failure waits for the next
 * week, and loses nothing that the chat had.
 */
async function fetchAvatars(
  media: IMessageMediaRepository,
  now: Date,
): Promise<void> {
  const types = container.resolve(ChannelRegistry).withAvatars();
  const chatIds = await media.claimAvatarChecksInternal(
    types,
    before(now, AVATAR_INTERVAL_MS),
    now,
    AVATAR_BATCH,
  );
  for (const chatId of chatIds) {
    try {
      await container.resolve(FetchAvatarUseCase).execute(chatId);
    } catch (error) {
      logger.warn(
        { chatId, error: error instanceof Error ? error.name : "unknown" },
        "the photo of a chat was not fetched",
      );
    }
  }
}
