import { inject, injectable } from "tsyringe";
import type { HistorySyncDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IHistorySyncsRepository } from "@modules/devices/domain/repository/history-syncs-repository.interface";
import type { ListHistorySyncsDTO } from "@modules/devices/application/dto/history-sync.dto";
import { PAIRING_IDLE_MS } from "./pairing-idle";

/** The imports of the account, newest first: the progress widget reads the
 *  active ones after a reload. A PAIRING one the phone stopped feeding is not
 *  active any more, though its row says so until the next start. */
@injectable()
export class ListHistorySyncsUseCase {
  constructor(
    @inject(DI_TOKENS.HistorySyncsRepository)
    private readonly historySyncs: IHistorySyncsRepository,
  ) {}

  async execute(
    accountId: string,
    query: ListHistorySyncsDTO,
  ): Promise<HistorySyncDTO[]> {
    const syncs = await this.historySyncs.list(accountId, {
      active: query.active,
    });
    const idleSince = Date.now() - PAIRING_IDLE_MS;
    return syncs
      .filter(
        (sync) =>
          !query.active ||
          sync.trigger !== "PAIRING" ||
          sync.updatedAt.getTime() >= idleSince,
      )
      .map((sync) => sync.toJSON());
  }
}
