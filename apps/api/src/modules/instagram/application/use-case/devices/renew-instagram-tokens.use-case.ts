import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IInstagramGraphApi } from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import type {
  IInstagramAccountsRepository,
  InstagramCredentials,
} from "@modules/instagram/domain/repository/instagram-accounts-repository.interface";
import {
  InstagramApiError,
  InstagramUnreachableError,
} from "@modules/instagram/domain/value-object/instagram-error";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

const DAY_MS = 24 * 60 * 60 * 1000;
/** A user's token lasts 60 days. From this many days before its end, each
 *  night asks Meta for a new one: that many attempts before it is over. */
export const RENEW_WITHIN_DAYS = 10;
/** Far more devices than one night has to renew. */
const MAX_TOKENS = 500;

/**
 * The daily renewal of the tokens that are about to expire: a user's token
 * of the login with Facebook that is still valid is exchanged for a new one.
 * Only the devices that need it are read. One that Meta does not renew, or
 * whose access to data ends (only a new login extends that), stays as it is:
 * the device then shows that it is about to expire, for somebody to log in
 * again. Returns how many were renewed.
 */
@injectable()
export class RenewInstagramTokensUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramAccountsRepository)
    private readonly accounts: IInstagramAccountsRepository,
    @inject(DI_TOKENS.InstagramGraphApi)
    private readonly graph: IInstagramGraphApi,
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute(now = new Date()): Promise<number> {
    if (!this.config.INSTAGRAM_ENABLED) return 0;
    const expiring = await this.accounts.listExpiringTokensInternal(
      now,
      new Date(now.getTime() + RENEW_WITHIN_DAYS * DAY_MS),
      MAX_TOKENS,
    );
    let renewed = 0;
    let failed = 0;
    for (const credentials of expiring) {
      let isRenewed = false;
      try {
        isRenewed = await this.renew(credentials);
      } catch (error) {
        // One account that cannot be renewed never keeps the others waiting.
        failed++;
        this.logger.error(
          {
            deviceId: credentials.deviceId,
            error: error instanceof Error ? error.message : String(error),
          },
          "instagram token renewal failed",
        );
      }
      if (isRenewed) renewed++;
      this.logger.info(
        { deviceId: credentials.deviceId, renewed: isRenewed },
        "instagram token renewal",
      );
    }
    // Nothing worked at all: the daily task logs it, and runs again tomorrow.
    if (failed > 0 && failed === expiring.length) {
      throw new Error("no token could be renewed");
    }
    return renewed;
  }

  /** A refusal here says nothing of the device: it is tried again the next
   *  night. */
  private async renew(credentials: InstagramCredentials): Promise<boolean> {
    // Sealed with another key: only a new token fixes it.
    if (credentials.token === null) return false;
    try {
      const next = await this.graph.refreshToken(credentials.token);
      // Meta may give the same token back, or one that ends no later.
      const isLater =
        next.expiresAt === null ||
        credentials.tokenExpiresAt === null ||
        next.expiresAt > credentials.tokenExpiresAt;
      if (!isLater) return false;
      return await this.accounts.refreshTokenInternal(
        credentials.deviceId,
        next,
        credentials.tokenChangedAt,
      );
    } catch (error) {
      if (
        error instanceof InstagramApiError ||
        error instanceof InstagramUnreachableError
      ) {
        return false;
      }
      throw error;
    }
  }
}
