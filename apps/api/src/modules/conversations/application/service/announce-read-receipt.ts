import type { SendChatReadReceiptUseCase } from "@modules/conversations/application/use-case/conversations/send-chat-read-receipt.use-case";
import type { ReadReceiptWork } from "@modules/conversations/domain/value-object/read-receipt-work";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

/**
 * Sends the receipt of a read that is already saved (the blue ticks, "Visto"),
 * in the background of this process: the request does not wait for the
 * channel. Nothing tries it again. A receipt that fails, or that a restart
 * drops, is lost, as one of a session that is offline, and the read stands.
 * Only opaque ids are logged.
 */
export function announceReadReceipt(
  sender: Pick<SendChatReadReceiptUseCase, "execute">,
  logger: ILoggerProvider,
  work: ReadReceiptWork,
): void {
  void sender.execute(work).catch((error: unknown) => {
    logger.warn(
      {
        chatId: work.chatId,
        error: error instanceof Error ? error.name : "unknown",
      },
      "Read receipt not sent; the read stays",
    );
  });
}
