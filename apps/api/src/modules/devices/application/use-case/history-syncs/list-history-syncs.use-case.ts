import { inject, injectable } from "tsyringe";
import type { HistorySyncDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { HistorySyncTracker } from "@modules/devices/application/service/history-sync-tracker.service";
import type { ListHistorySyncsDTO } from "@modules/devices/application/dto/history-sync.dto";
import type { IHistorySyncsRepository } from "@modules/devices/domain/repository/history-syncs-repository.interface";
import { PAIRING_IDLE_MS } from "@modules/devices/domain/value-object/history-sync";

/** The imports of the account, newest first: the progress widget reads the
 *  active ones after a reload. Those of the pairing come from the devices;
 *  the "sync now" ones from this process. */
@injectable()
export class ListHistorySyncsUseCase {
  constructor(
    @inject(DI_TOKENS.HistorySyncTracker)
    private readonly tracker: HistorySyncTracker,
    @inject(DI_TOKENS.HistorySyncsRepository)
    private readonly historySyncs: IHistorySyncsRepository,
  ) {}

  async execute(
    accountId: string,
    query: ListHistorySyncsDTO,
  ): Promise<HistorySyncDTO[]> {
    const filter = { active: query.active };
    const pairing = await this.historySyncs.listPairing(
      accountId,
      new Date(Date.now() - PAIRING_IDLE_MS),
      filter,
    );
    return [...this.tracker.list(accountId, filter), ...pairing]
      .map((sync) => sync.toJSON())
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}
