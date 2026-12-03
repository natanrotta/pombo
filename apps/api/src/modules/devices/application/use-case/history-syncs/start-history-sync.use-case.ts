import { inject, injectable } from "tsyringe";
import type { HistorySyncDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { IHistorySyncsRepository } from "@modules/devices/domain/repository/history-syncs-repository.interface";
import { HISTORY_SYNC_QUEUE } from "@modules/devices/domain/value-object/history-sync";
import { ConflictError, InternalError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { IQueueProvider } from "@shared/provider/queue-provider.interface";
import { PAIRING_IDLE_MS } from "./pairing-idle";

/**
 * "Sync now": a WhatsApp Web device that is connected asks its phone for the
 * older messages of its chats. Idempotent: while one import is active, starting
 * again returns it. The work is the row; the queue only drives it.
 */
@injectable()
export class StartHistorySyncUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.HistorySyncsRepository)
    private readonly historySyncs: IHistorySyncsRepository,
    @inject(DI_TOKENS.QueueProvider)
    private readonly queues: IQueueProvider,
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

    // The phone never says that an incomplete pairing import ended.
    const now = new Date();
    await this.historySyncs.closeIdlePairing(
      accountId,
      device.id,
      new Date(now.getTime() - PAIRING_IDLE_MS),
      now,
    );
    const active = await this.historySyncs.findActive(accountId, device.id);
    if (active) return active.toJSON();

    const created = await this.historySyncs.createManual(accountId, device.id);
    if (!created) {
      // Another start won the race: that one is the answer.
      const winner = await this.historySyncs.findActive(accountId, device.id);
      if (!winner) throw new InternalError("The active history sync vanished");
      return winner.toJSON();
    }
    // Saved first: a job that never reaches Redis is announced by the sweep.
    await this.queues.announce(HISTORY_SYNC_QUEUE, { syncId: created.id });
    return created.toJSON();
  }
}
