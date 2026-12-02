import { inject, injectable } from "tsyringe";
import type { InstagramInteractionDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { IInstagramInteractionsRepository } from "@modules/instagram/domain/repository/instagram-interactions-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/** One comment or mention, as the event `interaction.received` names it. */
@injectable()
export class GetInstagramInteractionUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.InstagramInteractionsRepository)
    private readonly interactions: IInstagramInteractionsRepository,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
    interactionId: string,
  ): Promise<InstagramInteractionDTO> {
    const device = await this.devicesRepository.findInstagram(
      accountId,
      deviceId,
    );
    const interaction =
      device && (await this.interactions.find(device.id, interactionId));
    if (!interaction) {
      throw new NotFoundError(
        "Interaction not found",
        undefined,
        ErrorCodes.NOT_FOUND,
      );
    }
    return interaction.toJSON(new Date());
  }
}
