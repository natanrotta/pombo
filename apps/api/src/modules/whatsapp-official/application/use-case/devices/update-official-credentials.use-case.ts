import { inject, injectable } from "tsyringe";
import type { OfficialDeviceDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { UpdateOfficialCredentialsDTO } from "@modules/whatsapp-official/application/dto/official-device.dto";
import { MetaTokenService } from "@modules/whatsapp-official/application/service/meta-token.service";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import type { IMetaCloudApi } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import type { IOfficialAccountsRepository } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

/** Replaces the token, for every device of its WABA: one typed by hand, or the
 *  one that a new login with Facebook becomes. */
@injectable()
export class UpdateOfficialCredentialsUseCase {
  constructor(
    @inject(DI_TOKENS.OfficialAccountsRepository)
    private readonly accounts: IOfficialAccountsRepository,
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.MetaCloudApi)
    private readonly meta: IMetaCloudApi,
    @inject(DI_TOKENS.MetaTokenService)
    private readonly tokens: MetaTokenService,
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute(
    accountId: string,
    userId: string,
    deviceId: string,
    dto: UpdateOfficialCredentialsDTO,
  ): Promise<OfficialDeviceDTO> {
    const { officialAccountId, wabaId } = await this.official.credentials(
      accountId,
      deviceId,
    );
    const token =
      "token" in dto
        ? dto.token
        : await this.meta
            .exchangeLogin(dto.accessToken)
            .catch((error: unknown): never => {
              throw this.tokens.translate(error, "inspect");
            });
    const expiresAt = await this.tokens.verify(token, wabaId);
    // Whoever removed the old token may have removed the app from the account.
    try {
      await this.meta.subscribe(token, wabaId);
    } catch (error) {
      throw this.tokens.translate(error, "subscribe");
    }
    await this.accounts.updateToken(
      accountId,
      officialAccountId,
      token,
      expiresAt,
    );
    this.logger.info({ accountId, userId, deviceId }, "official token changed");

    const device = await this.devicesRepository.findOfficial(
      accountId,
      deviceId,
    );
    if (device) return device.toJSON();
    throw new NotFoundError(
      "Device not found",
      undefined,
      ErrorCodes.DEVICE_NOT_FOUND,
    );
  }
}
