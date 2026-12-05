import { inject, injectable } from "tsyringe";
import type { HistorySyncDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { HistorySyncTracker } from "@modules/devices/application/service/history-sync-tracker.service";
import type { IHistorySyncsRepository } from "@modules/devices/domain/repository/history-syncs-repository.interface";
import { PAIRING_IDLE_MS } from "@modules/devices/domain/value-object/history-sync";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/**
 * Stops an import: a "sync now" of this process before its next chat, or the
 * import of the pairing (whose id is the device's). The messages already
 * imported stay. Cancelling one that already ended changes nothing.
 */
@injectable()
export class CancelHistorySyncUseCase {
  constructor(
    @inject(DI_TOKENS.HistorySyncTracker)
    private readonly tracker: HistorySyncTracker,
    @inject(DI_TOKENS.HistorySyncsRepository)
    private readonly historySyncs: IHistorySyncsRepository,
  ) {}

  async execute(accountId: string, id: string): Promise<HistorySyncDTO> {
    const now = new Date();
    const sync =
      this.tracker.cancel(accountId, id, now) ??
      (await this.historySyncs.stopPairing(
        accountId,
        id,
        new Date(now.getTime() - PAIRING_IDLE_MS),
      ));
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
