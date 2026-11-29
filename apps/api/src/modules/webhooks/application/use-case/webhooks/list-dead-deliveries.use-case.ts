import { inject, injectable } from "tsyringe";
import type { WebhookDeliveryDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { IWebhookDeliveriesRepository } from "@modules/webhooks/domain/repository/webhook-deliveries-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

const MAX_DELIVERIES = 50;

/** The webhooks of a device that were never accepted. */
@injectable()
export class ListDeadDeliveriesUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.WebhookDeliveriesRepository)
    private readonly deliveries: IWebhookDeliveriesRepository,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
  ): Promise<WebhookDeliveryDTO[]> {
    const device = await this.devicesRepository.findById(accountId, deviceId);
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }
    const dead = await this.deliveries.listDead(
      accountId,
      device.id,
      MAX_DELIVERIES,
    );
    return dead.map((delivery) => delivery.toJSON());
  }
}
