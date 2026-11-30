import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { IWhatsAppGateway } from "@modules/devices/domain/provider/whatsapp-gateway.interface";
import type { DeviceConnectionResponseDTO } from "@pingo/shared-types";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/**
 * Asks for the session to be up. With keys it logs in; without them it starts a
 * pairing. It does not wait for the result, which shows in the device status.
 */
@injectable()
export class ConnectDeviceUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.WhatsAppGateway)
    private readonly gateway: IWhatsAppGateway,
  ) {}

  async execute(
    accountId: string,
    id: string,
  ): Promise<DeviceConnectionResponseDTO> {
    const device = await this.devicesRepository.findById(accountId, id);
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }

    await this.gateway.connect(device.id);

    // The connector has already saved the new status.
    const current = await this.devicesRepository.findById(accountId, id);
    return { id: device.id, status: (current ?? device).status };
  }
}
