import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { IWhatsAppGateway } from "@modules/devices/domain/provider/whatsapp-gateway.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import type { IStorageProvider } from "@shared/provider/storage-provider.interface";
import { deleteDeviceFiles } from "@shared/util/stored-folders";

/**
 * Unlinks the number, then deletes the device and everything it owns, its
 * files in the storage included. If the connector does not answer, nothing is
 * deleted: the keys would be left behind with no device to unlink them.
 */
@injectable()
export class DeleteDeviceUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.WhatsAppGateway)
    private readonly gateway: IWhatsAppGateway,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
    @inject(DI_TOKENS.StorageProvider)
    private readonly storage: IStorageProvider,
  ) {}

  async execute(accountId: string, id: string, userId: string): Promise<void> {
    const device = await this.devicesRepository.findById(accountId, id);
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }

    await this.gateway.logout(device.id);
    await this.devicesRepository.delete(accountId, device.id);
    await deleteDeviceFiles(this.storage, this.logger, accountId, device.id);
    this.logger.info(
      { accountId, userId, deviceId: device.id },
      "device deleted",
    );
  }
}
