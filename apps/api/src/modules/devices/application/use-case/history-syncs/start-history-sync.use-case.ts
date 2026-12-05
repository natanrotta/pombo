import { inject, injectable } from "tsyringe";
import type { HistorySyncDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { HistorySyncTracker } from "@modules/devices/application/service/history-sync-tracker.service";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { IHistorySyncsRepository } from "@modules/devices/domain/repository/history-syncs-repository.interface";
import { PAIRING_IDLE_MS } from "@modules/devices/domain/value-object/history-sync";
import { ConflictError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import { RunHistorySyncUseCase } from "./run-history-sync.use-case";

/**
 * "Sync now": a WhatsApp Web device that is connected asks its phone for the
 * older messages of its chats. Idempotent in this process: while one import is
 * active, starting again returns it. It runs in the background of this
 * process, and takes the place of the import of the pairing, if one runs.
 */
@injectable()
export class StartHistorySyncUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.HistorySyncsRepository)
    private readonly historySyncs: IHistorySyncsRepository,
    @inject(DI_TOKENS.HistorySyncTracker)
    private readonly tracker: HistorySyncTracker,
    @inject(RunHistorySyncUseCase)
    private readonly runner: Pick<RunHistorySyncUseCase, "execute">,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute(accountId: string, deviceId: string): Promise<HistorySyncDTO> {
    const device = await this.devicesRepository.findAny(accountId, deviceId);
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }
    if (device.type !== "WHATSAPP" || !device.isConnected) {
      throw new ConflictError(
        "Only a connected WhatsApp Web device can sync its history",
        undefined,
        ErrorCodes.HISTORY_SYNC_UNAVAILABLE,
      );
    }

    const now = new Date();
    // Both would ask the phone at once: the pairing one gives way.
    await this.historySyncs.stopPairing(
      accountId,
      device.id,
      new Date(now.getTime() - PAIRING_IDLE_MS),
    );
    const { sync, isNew } = this.tracker.start(
      { accountId, deviceId: device.id, deviceName: device.name },
      now,
    );
    if (isNew) {
      void this.runner.execute(sync.id).catch((error: unknown) => {
        this.tracker.finish(
          sync.id,
          "FAILED",
          ErrorCodes.INTERNAL_ERROR,
          new Date(),
        );
        this.logger.error(
          {
            deviceId: device.id,
            error: error instanceof Error ? error.name : "unknown",
          },
          "a history sync stopped",
        );
      });
    }
    return sync.toJSON();
  }
}
