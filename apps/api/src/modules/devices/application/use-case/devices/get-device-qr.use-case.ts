import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { IWhatsAppGateway } from "@modules/devices/domain/provider/whatsapp-gateway.interface";
import type { DeviceQrResponseDTO } from "@pingo/shared-types";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/**
 * The pairing QR, polled by the connect modal. The status and the code are two
 * reads, so `{ QR_PENDING, null }` can happen between two codes: the next poll
 * settles it.
 */
@injectable()
export class GetDeviceQrUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.WhatsAppGateway)
    private readonly gateway: IWhatsAppGateway,
  ) {}

  async execute(accountId: string, id: string): Promise<DeviceQrResponseDTO> {
    const device = await this.devicesRepository.findById(accountId, id);
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }

    const qr =
      device.status === "QR_PENDING"
        ? await this.gateway.getQr(device.id)
        : null;
    return { status: device.status, qr };
  }
}
