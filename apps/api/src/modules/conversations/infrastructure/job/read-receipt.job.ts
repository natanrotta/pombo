import { container } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { SendChatReadReceiptUseCase } from "@modules/conversations/application/use-case/conversations";
import {
  CHAT_READ_RECEIPT_QUEUE,
  type ReadReceiptWork,
} from "@modules/conversations/domain/value-object/read-receipt-queue";
import type { IDeadLettersRepository } from "@modules/queues/domain/repository/dead-letters-repository.interface";
import type {
  IQueueProvider,
  WorkSource,
} from "@shared/provider/queue-provider.interface";

/**
 * The read is the row (`message.read_at`), saved before the job; the receipt
 * has none. So the sweep finds nothing to announce, and a receipt that failed
 * every attempt stays in the dead letters: a redrive tries it once more.
 */
export function registerReadReceiptQueue(queues: IQueueProvider): void {
  const deadLetters = container.resolve<IDeadLettersRepository>(
    DI_TOKENS.DeadLettersRepository,
  );
  const source: WorkSource<ReadReceiptWork> = {
    claimPending: async () => [],
    fail: (failure) => deadLetters.record(failure),
    reopen: async () => true,
    stateOf: async () => "failed",
  };
  queues.register(
    CHAT_READ_RECEIPT_QUEUE,
    ({ data }) => container.resolve(SendChatReadReceiptUseCase).execute(data),
    source,
  );
}
