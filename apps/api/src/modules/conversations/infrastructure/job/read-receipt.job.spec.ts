import { DI_TOKENS } from "@core/container/tokens";
import { SendChatReadReceiptUseCase } from "@modules/conversations/application/use-case/conversations";
import {
  CHAT_READ_RECEIPT_QUEUE,
  type ReadReceiptWork,
} from "@modules/conversations/domain/value-object/read-receipt-queue";
import { mockDeadLettersRepository } from "@modules/queues/test/mock-dead-letters.repository";
import type {
  QueueHandler,
  WorkSource,
} from "@shared/provider/queue-provider.interface";
import { mockQueueProvider } from "@test/mocks";
import { registerReadReceiptQueue } from "./read-receipt.job";

const registry = vi.hoisted(() => new Map<unknown, unknown>());
vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: (token: unknown) => registry.get(token) },
}));

describe("the read receipt queue", () => {
  const work: ReadReceiptWork = {
    chatId: "chat-1",
    readAt: "2026-12-03T12:00:00.000Z",
  };

  const setup = () => {
    const queues = mockQueueProvider();
    const deadLetters = mockDeadLettersRepository();
    const execute = vi.fn().mockResolvedValue(undefined);
    registry
      .set(DI_TOKENS.DeadLettersRepository, deadLetters)
      .set(SendChatReadReceiptUseCase, { execute });
    registerReadReceiptQueue(queues);
    const [queue, handler, source] = queues.register.mock.calls[0] as [
      unknown,
      QueueHandler<ReadReceiptWork>,
      WorkSource<ReadReceiptWork>,
    ];
    return { queue, handler, source, deadLetters, execute };
  };

  it("sends the receipt of the job's mark", async () => {
    const { queue, handler, execute } = setup();
    expect(queue).toBe(CHAT_READ_RECEIPT_QUEUE);
    await handler({ data: work });
    expect(execute).toHaveBeenCalledWith(work);
  });

  it("has no rows to sweep, and keeps a failure in the dead letters", async () => {
    const { source, deadLetters } = setup();
    expect(await source.claimPending(new Date(), 10)).toEqual([]);
    expect(await source.reopen(work)).toBe(true);
    expect(await source.stateOf(work)).toBe("failed");
    const failure = {
      queue: CHAT_READ_RECEIPT_QUEUE.name,
      jobId: "j",
      key: "k",
      data: work,
      work,
      errorKind: "MetaApiError",
      errorMessage: "down",
      attempts: 5,
      failedAt: new Date(),
    };
    await source.fail(failure);
    expect(deadLetters.record).toHaveBeenCalledWith(failure);
  });
});
