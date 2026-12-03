import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { DeviceResponseDTO } from "@pingo/shared-types";
import type { RenameDeviceDTO } from "@modules/devices/application/dto/device.dto";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

/**
 * Renames a device of any type. Scoped by account (R1): the repository raises
 * DEVICE_NOT_FOUND for another account's id, and DEVICE_NAME_TAKEN when the
 * account already has a device with that name.
 */
@injectable()
export class RenameDeviceUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute(
    accountId: string,
    id: string,
    input: RenameDeviceDTO,
    userId: string,
  ): Promise<DeviceResponseDTO> {
    const device = await this.devicesRepository.rename(
      accountId,
      id,
      input.name,
    );
    this.logger.info({ accountId, userId, deviceId: id }, "device renamed");
    return device.toJSON();
  }
}
