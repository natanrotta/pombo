import { inject, injectable } from "tsyringe";
import type { HistorySyncDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IHistorySyncsRepository } from "@modules/devices/domain/repository/history-syncs-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/**
 * Stops an import: the job sees it before the next chat. The messages already
 * imported stay. Cancelling one that already ended changes nothing.
 */
@injectable()
export class CancelHistorySyncUseCase {
  constructor(
    @inject(DI_TOKENS.HistorySyncsRepository)
    private readonly historySyncs: IHistorySyncsRepository,
  ) {}

  async execute(accountId: string, id: string): Promise<HistorySyncDTO> {
    const sync = await this.historySyncs.cancel(accountId, id, new Date());
    if (!sync) {
      throw new NotFoundError(
        "History sync not found",
        undefined,
        ErrorCodes.HISTORY_SYNC_NOT_FOUND,
      );
    }
    return sync.toJSON();
  }
}
