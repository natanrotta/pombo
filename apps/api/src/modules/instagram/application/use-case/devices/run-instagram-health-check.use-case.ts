import { inject, injectable } from "tsyringe";
import type { InstagramDeviceDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import { CheckInstagramHealthUseCase } from "@modules/instagram/application/use-case/devices/check-instagram-health.use-case";
import { InstagramUnreachableError } from "@modules/instagram/domain/value-object/instagram-error";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/**
 * The check that a person asks for on the device's page: asks Meta now whether
 * the token still reaches the account, and returns the device as it then is.
 * Nothing checks by the clock.
 */
@injectable()
export class RunInstagramHealthCheckUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramApiService)
    private readonly instagram: InstagramApiService,
    @inject(CheckInstagramHealthUseCase)
    private readonly check: CheckInstagramHealthUseCase,
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
  ): Promise<InstagramDeviceDTO> {
    // Only a device of this account: the check itself has no tenant.
    const before = await this.instagram.credentials(accountId, deviceId);
    const hasAnswered = await this.check.execute(deviceId);
    const device = await this.devicesRepository.findInstagram(
      accountId,
      deviceId,
    );
    // Without an answer and with nothing changed, nothing was checked: saying
    // that all is well would be a guess. A refusal that changed the state is
    // told by the device itself.
    if (device && !hasAnswered && device.toJSON().status === before.status) {
      throw new InstagramUnreachableError(false);
    }
    if (device) return device.toJSON();
    throw new NotFoundError(
      "Device not found",
      undefined,
      ErrorCodes.DEVICE_NOT_FOUND,
    );
  }
}
