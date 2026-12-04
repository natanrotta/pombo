import { inject, injectable } from "tsyringe";
import type { InstagramDeviceDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { UpdateInstagramCredentialsDTO } from "@modules/instagram/application/dto/instagram.dto";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import type { IInstagramGraphApi } from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import type { IInstagramAccountsRepository } from "@modules/instagram/domain/repository/instagram-accounts-repository.interface";
import { INSTAGRAM_WEBHOOK_FIELDS } from "@modules/instagram/domain/value-object/instagram-webhook";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

/** Replaces the token with the one that a new login with Facebook becomes. It
 *  has to reach the same account. */
@injectable()
export class UpdateInstagramCredentialsUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramAccountsRepository)
    private readonly accounts: IInstagramAccountsRepository,
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.InstagramGraphApi)
    private readonly graph: IInstagramGraphApi,
    @inject(DI_TOKENS.InstagramApiService)
    private readonly instagram: InstagramApiService,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute(
    accountId: string,
    userId: string,
    deviceId: string,
    { accessToken }: UpdateInstagramCredentialsDTO,
  ): Promise<InstagramDeviceDTO> {
    const { instagramId, status } = await this.instagram.credentials(
      accountId,
      deviceId,
    );
    try {
      const token = await this.graph.exchangeLogin(accessToken);
      const account = await this.graph.inspect(token, instagramId);
      // Whoever removed the old token may have removed the app from the account.
      await this.graph.subscribe(
        { instagramId, token },
        INSTAGRAM_WEBHOOK_FIELDS,
      );
      await this.accounts.updateToken(accountId, deviceId, {
        token,
        expiresAt: account.expiresAt,
      });
    } catch (error) {
      throw this.instagram.translateTokenError(error);
    }
    if (status === "CREDENTIALS_INVALID") {
      await this.accounts.recoverInternal(deviceId);
    }
    this.logger.info(
      { accountId, userId, deviceId },
      "Instagram token changed",
    );

    const device = await this.devicesRepository.findInstagram(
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
