import { DI_TOKENS } from "@core/container/tokens";
import { RunHistorySyncUseCase } from "@modules/devices/application/use-case/history-syncs";
import {
  HISTORY_SYNC_QUEUE,
  type HistorySyncWork,
} from "@modules/devices/domain/value-object/history-sync";
import { InMemoryHistorySyncsRepository } from "@modules/devices/test/in-memory-history-syncs.repository";
import type {
  QueueHandler,
  WorkSource,
} from "@shared/provider/queue-provider.interface";
import { mockQueueProvider } from "@test/mocks";
import { registerHistorySyncQueue } from "./history-sync.job";

const registry = vi.hoisted(() => new Map<unknown, unknown>());
vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: (token: unknown) => registry.get(token) },
}));

describe("the history sync queue", () => {
  const setup = () => {
    const queues = mockQueueProvider();
    const syncs = new InMemoryHistorySyncsRepository();
    const execute = vi.fn().mockResolvedValue(undefined);
    registry
      .set(DI_TOKENS.HistorySyncsRepository, syncs)
      .set(RunHistorySyncUseCase, { execute });
    registerHistorySyncQueue(queues);
    const [queue, handler, source] = queues.register.mock.calls[0] as [
      unknown,
      QueueHandler<HistorySyncWork>,
      WorkSource<HistorySyncWork>,
    ];
    return { queue, handler, source, syncs, execute };
  };

  it("runs the job's import", async () => {
    const { queue, handler, execute } = setup();
    expect(queue).toBe(HISTORY_SYNC_QUEUE);
    await handler({ data: { syncId: "s-1" } });
    expect(execute).toHaveBeenCalledWith({ syncId: "s-1" });
  });

  it("sweeps the active manual imports, and follows their rows", async () => {
    const { source, syncs } = setup();
    const manual = syncs.seed({ status: "RUNNING" });
    syncs.seed({ deviceId: "d-2", trigger: "PAIRING", status: "RUNNING" });
    const done = syncs.seed({ deviceId: "d-3", status: "DONE" });
    const pending = await source.claimPending(new Date(), 10);
    expect(pending.map((work) => work.data)).toEqual([{ syncId: manual.id }]);
    expect(await source.stateOf({ syncId: manual.id })).toBe("pending");
    expect(await source.stateOf({ syncId: done.id })).toBe("done");
    expect(await source.stateOf({ syncId: "gone" })).toBe("gone");
    expect(await source.reopen({ syncId: manual.id })).toBe(true);
    expect(await source.reopen({ syncId: done.id })).toBe(false);
  });

  it("keeps a failure in the dead letters through the repository", async () => {
    const { source, syncs } = setup();
    const failure = {
      queue: HISTORY_SYNC_QUEUE.name,
      jobId: "j",
      key: "s-1",
      data: { syncId: "s-1" },
      work: { syncId: "s-1" },
      errorKind: "Error",
      errorMessage: "boom",
      attempts: 3,
      failedAt: new Date(),
    };
    await source.fail(failure);
    expect(syncs.failures).toEqual([failure]);
  });
});
