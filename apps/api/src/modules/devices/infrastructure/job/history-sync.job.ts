import { container } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { RunHistorySyncUseCase } from "@modules/devices/application/use-case/history-syncs";
import type { IHistorySyncsRepository } from "@modules/devices/domain/repository/history-syncs-repository.interface";
import {
  HISTORY_SYNC_QUEUE,
  type HistorySyncWork,
} from "@modules/devices/domain/value-object/history-sync";
import type {
  IQueueProvider,
  WorkSource,
} from "@shared/provider/queue-provider.interface";

/** A job runs for minutes: the sweep tells a worker again only after this,
 *  and a job of the same key is ignored while one runs (`once`). */
const OVERDUE_MS = 30 * 60 * 1000;

export function registerHistorySyncQueue(queues: IQueueProvider): void {
  const syncs = container.resolve<IHistorySyncsRepository>(
    DI_TOKENS.HistorySyncsRepository,
  );
  const source: WorkSource<HistorySyncWork> = {
    claimPending: async (now, limit) =>
      (
        await syncs.claimPendingInternal(
          new Date(now.getTime() - OVERDUE_MS),
          now,
          limit,
        )
      ).map(({ syncId, since }) => ({ data: { syncId }, since })),
    fail: (failure) => syncs.failInternal(failure),
    reopen: ({ syncId }) => syncs.reopenInternal(syncId),
    stateOf: ({ syncId }) => syncs.stateInternal(syncId),
  };
  queues.register(
    HISTORY_SYNC_QUEUE,
    ({ data }) => container.resolve(RunHistorySyncUseCase).execute(data),
    source,
  );
}
