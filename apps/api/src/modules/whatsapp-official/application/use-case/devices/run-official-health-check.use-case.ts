import { inject, injectable } from "tsyringe";
import type { OfficialDeviceDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import { CheckOfficialHealthUseCase } from "@modules/whatsapp-official/application/use-case/devices/check-official-health.use-case";
import { MetaUnreachableError } from "@modules/whatsapp-official/domain/value-object/meta-error";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/**
 * The check that a person asks for on the device's page: asks Meta now whether
 * the number can send, and returns the device as it then is. Nothing checks by
 * the clock.
 */
@injectable()
export class RunOfficialHealthCheckUseCase {
  constructor(
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
    @inject(CheckOfficialHealthUseCase)
    private readonly check: CheckOfficialHealthUseCase,
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
  ): Promise<OfficialDeviceDTO> {
    // Only a device of this account: the check itself has no tenant.
    const before = await this.official.credentials(accountId, deviceId);
    const hasAnswered = await this.check.execute(deviceId);
    const device = await this.devicesRepository.findOfficial(
      accountId,
      deviceId,
    );
    // Without an answer and with nothing changed, nothing was checked: saying
    // that all is well would be a guess. A refusal that changed the state is
    // told by the device itself.
    if (device && !hasAnswered && device.toJSON().status === before.status) {
      throw new MetaUnreachableError(false);
    }
    if (device) return device.toJSON();
    throw new NotFoundError(
      "Device not found",
      undefined,
      ErrorCodes.DEVICE_NOT_FOUND,
    );
  }
}
