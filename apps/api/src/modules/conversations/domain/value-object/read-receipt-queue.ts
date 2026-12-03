import { z } from "zod";
import type { QueueDefinition } from "@shared/provider/queue-provider.interface";

/** A chat that Pingo marked as read: the messages that this mark read (their
 *  `read_at` is `readAt`) still owe the other person their receipt. */
export interface ReadReceiptWork {
  chatId: string;
  /** ISO 8601: the `read_at` that the local mark gave them. */
  readAt: string;
}

/**
 * The receipt that the provider shows to the person (the blue ticks, "Visto").
 * The read itself is already saved when the job is added: a failure here never
 * changes it. No row backs a receipt, so one that fails every attempt goes to
 * the dead letters and is lost, like a receipt of a session that is offline.
 */
export const CHAT_READ_RECEIPT_QUEUE: QueueDefinition<ReadReceiptWork> = {
  name: "chat-read-receipt",
  schema: z.object({
    chatId: z.string().min(1),
    readAt: z.string().datetime(),
  }),
  // One job per mark: two marks of a chat owe receipts for different messages.
  key: ({ chatId, readAt }) => `${chatId}@${Date.parse(readAt)}`,
  mode: "once",
  concurrency: 4,
  attempts: 5,
  backoffMs: 5000,
};
