import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { IWhatsAppGateway } from "@modules/devices/domain/provider/whatsapp-gateway.interface";
import type { DeviceConnectionResponseDTO } from "@pingo/shared-types";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/**
 * Pauses the session and keeps the pairing: connecting again needs no QR code.
 * Pairing can require a passkey on the phone, so it is never thrown away by a
 * plain disconnect. To end it, use `UnlinkDeviceUseCase`.
 */
@injectable()
export class DisconnectDeviceUseCase {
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

    await this.gateway.pause(device.id);

    // The connector has already saved the new status.
    const current = await this.devicesRepository.findById(accountId, id);
    return { id: device.id, status: (current ?? device).status };
  }
}
