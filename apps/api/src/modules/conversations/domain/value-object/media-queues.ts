import { z } from "zod";
import type { QueueDefinition } from "@shared/provider/queue-provider.interface";

export interface MediaStoreWork {
  mediaId: string;
}

export interface AvatarWork {
  chatId: string;
}

/** Copies the file of a message from its channel to the storage. A channel
 *  keeps a file for days only, so it is tried soon and a few times. */
export const MEDIA_STORE_QUEUE: QueueDefinition<MediaStoreWork> = {
  name: "media-store",
  schema: z.object({ mediaId: z.string().uuid() }),
  key: ({ mediaId }) => mediaId,
  mode: "once",
  concurrency: 2,
  attempts: 5,
  backoffMs: 30_000,
};

/** Copies the photo of a chat to the storage, and checks it again weekly. A
 *  failure loses nothing: the next check comes by itself. */
export const AVATAR_FETCH_QUEUE: QueueDefinition<AvatarWork> = {
  name: "avatar-fetch",
  schema: z.object({ chatId: z.string().min(1) }),
  key: ({ chatId }) => chatId,
  mode: "once",
  concurrency: 2,
  attempts: 3,
  backoffMs: 60_000,
};
