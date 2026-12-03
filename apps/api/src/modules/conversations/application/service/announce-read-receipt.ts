import {
  CHAT_READ_RECEIPT_QUEUE,
  type ReadReceiptWork,
} from "@modules/conversations/domain/value-object/read-receipt-queue";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import type { IQueueProvider } from "@shared/provider/queue-provider.interface";

/**
 * Queues the receipt of a read that is already saved. A queue that is down
 * never fails the request: the read stands, and a receipt that is not owed by
 * any row is simply lost, as one of a session that is offline. The queue
 * provider reports its own infra failures; this only logs, with opaque ids.
 */
export async function announceReadReceipt(
  queues: IQueueProvider,
  logger: ILoggerProvider,
  work: ReadReceiptWork,
): Promise<void> {
  try {
    await queues.announce(CHAT_READ_RECEIPT_QUEUE, work);
  } catch (error) {
    logger.error(
      {
        queue: CHAT_READ_RECEIPT_QUEUE.name,
        chatId: work.chatId,
        error: error instanceof Error ? error.message : String(error),
      },
      "Read receipt not queued; the read stays",
    );
  }
}
