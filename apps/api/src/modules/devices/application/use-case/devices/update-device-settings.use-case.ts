import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { DeviceResponseDTO } from "@pingo/shared-types";
import { UpdateDeviceSettingsDTO } from "@modules/devices/application/dto/device.dto";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

/** Changes the device's own settings. */
@injectable()
export class UpdateDeviceSettingsUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute(
    accountId: string,
    id: string,
    settings: UpdateDeviceSettingsDTO,
    userId: string,
  ): Promise<DeviceResponseDTO> {
    const device = await this.devicesRepository.updateSettings(
      accountId,
      id,
      settings,
    );
    // It can turn the approval off, so it leaves a trail.
    this.logger.info(
      { accountId, userId, deviceId: id, ...settings },
      "device settings changed",
    );
    return device.toJSON();
  }
}
