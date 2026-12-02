import { inject, injectable } from "tsyringe";
import type { InstagramInteractionDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { IInstagramInteractionsRepository } from "@modules/instagram/domain/repository/instagram-interactions-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/** What can still be done about the comments and mentions of the messages on
 *  screen. An id of another device is left out. */
@injectable()
export class GetInstagramInteractionsByIdsUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.InstagramInteractionsRepository)
    private readonly interactions: IInstagramInteractionsRepository,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
    ids: string[],
  ): Promise<InstagramInteractionDTO[]> {
    const device = await this.devicesRepository.findInstagram(
      accountId,
      deviceId,
    );
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }
    const found = await this.interactions.findMany(device.id, [
      ...new Set(ids),
    ]);
    const now = new Date();
    return found.map((interaction) => interaction.toJSON(now));
  }
}
