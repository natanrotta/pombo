import { z } from "zod";
import type { QueueDefinition } from "@shared/provider/queue-provider.interface";

export interface AvatarWork {
  chatId: string;
}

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
