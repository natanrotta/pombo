import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { ConnectionLogEntryDTO } from "@pingo/shared-types";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

const MAX_ENTRIES = 100;

/** Why the session went up and down, newest first. */
@injectable()
export class ListConnectionLogUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
  ) {}

  async execute(
    accountId: string,
    id: string,
  ): Promise<ConnectionLogEntryDTO[]> {
    const device = await this.devicesRepository.findById(accountId, id);
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }

    return this.devicesRepository.listConnectionLog(
      accountId,
      device.id,
      MAX_ENTRIES,
    );
  }
}
