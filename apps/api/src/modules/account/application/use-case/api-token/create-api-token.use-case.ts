import { inject, injectable } from "tsyringe";
import type { CreateApiTokenResponseDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { CreateApiTokenDTO } from "@modules/account/application/dto/api-token.dto";
import { generateApiToken } from "@modules/account/application/service/api-token.generator";
import type { IApiTokenRepository } from "@modules/account/domain/repository/api-token-repository.interface";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

export interface CreateApiTokenInput extends CreateApiTokenDTO {
  accountId: string;
  userId: string;
}

/**
 * Issues a token for one device of the account. The clear value is returned
 * here and never again: only its hash is stored (R22).
 *
 * The device must be the account's: a token bound to a device nobody can see
 * would only ever answer 404.
 */
@injectable()
export class CreateApiTokenUseCase {
  constructor(
    @inject(DI_TOKENS.ApiTokenRepository)
    private readonly apiTokenRepository: IApiTokenRepository,
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute({
    accountId,
    userId,
    ...settings
  }: CreateApiTokenInput): Promise<CreateApiTokenResponseDTO> {
    for (const deviceId of settings.deviceIds) {
      const device = await this.devicesRepository.findAny(accountId, deviceId);
      if (!device) {
        throw new NotFoundError(
          "Device not found",
          undefined,
          ErrorCodes.DEVICE_NOT_FOUND,
        );
      }
    }

    const { token, tokenHash, tokenPrefix } = generateApiToken();
    const created = await this.apiTokenRepository.create({
      ...settings,
      accountId,
      tokenHash,
      tokenPrefix,
      createdByUserId: userId,
    });
    this.logger.info(
      {
        accountId,
        userId,
        tokenId: created.id,
        scopes: settings.scopes,
        recipientRule: settings.recipientRule,
      },
      "api token created",
    );
    return { token, apiToken: created.toJSON() };
  }
}
