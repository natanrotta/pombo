import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IInstagramAccountsRepository } from "@modules/instagram/domain/repository/instagram-accounts-repository.interface";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

/** Far more devices than one day sees expire. */
const MAX_DEVICES = 500;

/**
 * The daily check of the tokens' end date. A token of Meta cannot be renewed
 * without a new login (its access to data ends regardless), so the devices
 * whose token has ended are marked without access, with the reason the
 * customer reads in the device's events. They work again once somebody
 * reconnects with Facebook. Returns how many were marked.
 */
@injectable()
export class ExpireInstagramTokensUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramAccountsRepository)
    private readonly accounts: IInstagramAccountsRepository,
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute(now = new Date()): Promise<number> {
    if (!this.config.INSTAGRAM_ENABLED) return 0;
    const deviceIds = await this.accounts.listExpiredTokenDevicesInternal(
      now,
      MAX_DEVICES,
    );
    for (const deviceId of deviceIds) {
      await this.accounts.setStatusInternal(
        deviceId,
        "CREDENTIALS_INVALID",
        "auth_invalid",
      );
    }
    if (deviceIds.length > 0) {
      this.logger.info(
        { devices: deviceIds.length },
        "instagram tokens expired",
      );
    }
    return deviceIds.length;
  }
}
