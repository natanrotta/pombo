import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IOfficialAccountsRepository } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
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
export class ExpireOfficialTokensUseCase {
  constructor(
    @inject(DI_TOKENS.OfficialAccountsRepository)
    private readonly accounts: IOfficialAccountsRepository,
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute(now = new Date()): Promise<number> {
    if (!this.config.WHATSAPP_OFFICIAL_ENABLED) return 0;
    const deviceIds = await this.accounts.listExpiredTokenDevicesInternal(
      now,
      MAX_DEVICES,
    );
    if (deviceIds.length === 0) return 0;
    await this.accounts.setStatusInternal(
      deviceIds,
      "CREDENTIALS_INVALID",
      "auth_invalid",
    );
    this.logger.info({ devices: deviceIds.length }, "official tokens expired");
    return deviceIds.length;
  }
}
