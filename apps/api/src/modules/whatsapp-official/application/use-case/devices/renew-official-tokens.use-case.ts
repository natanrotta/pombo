import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IMetaCloudApi } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import type {
  ExpiringOfficialToken,
  IOfficialAccountsRepository,
} from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import {
  MetaApiError,
  MetaUnreachableError,
} from "@modules/whatsapp-official/domain/value-object/meta-error";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

const DAY_MS = 24 * 60 * 60 * 1000;
/** A user's token lasts 60 days. From this many days before its end, each
 *  night asks Meta for a new one: that many attempts before it is over. */
export const RENEW_WITHIN_DAYS = 10;
/** Far more accounts than one night has to renew. */
const MAX_TOKENS = 500;

/**
 * The daily renewal of the tokens of Meta that are about to expire: a user's
 * token of 60 days that is still valid is exchanged for a new one. Only the
 * accounts that need it are read. One that Meta does not renew stays as it is:
 * the device then shows that it is about to expire, for somebody to log in
 * again. Returns how many were renewed.
 */
@injectable()
export class RenewOfficialTokensUseCase {
  constructor(
    @inject(DI_TOKENS.OfficialAccountsRepository)
    private readonly accounts: IOfficialAccountsRepository,
    @inject(DI_TOKENS.MetaCloudApi)
    private readonly meta: IMetaCloudApi,
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute(now = new Date()): Promise<number> {
    if (!this.config.WHATSAPP_OFFICIAL_ENABLED) return 0;
    const expiring = await this.accounts.listExpiringTokensInternal(
      now,
      new Date(now.getTime() + RENEW_WITHIN_DAYS * DAY_MS),
      MAX_TOKENS,
    );
    let renewed = 0;
    let failed = 0;
    for (const current of expiring) {
      let isRenewed = false;
      try {
        isRenewed = await this.renew(current);
      } catch (error) {
        // One account that cannot be renewed never keeps the others waiting.
        failed++;
        this.logger.error(
          {
            officialAccountId: current.officialAccountId,
            error: error instanceof Error ? error.message : String(error),
          },
          "official token renewal failed",
        );
      }
      if (isRenewed) renewed++;
      this.logger.info(
        {
          officialAccountId: current.officialAccountId,
          renewed: isRenewed,
        },
        "official token renewal",
      );
    }
    // Nothing worked at all: the daily task logs it, and runs again tomorrow.
    if (failed > 0 && failed === expiring.length) {
      throw new Error("no token could be renewed");
    }
    return renewed;
  }

  private async renew(current: ExpiringOfficialToken): Promise<boolean> {
    // Sealed with another key: only a new token fixes it.
    if (current.token === null) return false;
    const next = await this.exchange(current.token);
    // Meta may give the same token back, or one that ends no later.
    const isLater =
      next !== null &&
      (next.expiresAt === null || next.expiresAt > current.expiresAt);
    if (!isLater) return false;
    return this.accounts.renewTokenInternal(
      current.officialAccountId,
      next,
      current.savedAt,
    );
  }

  /** Null when Meta gives no token to trust. A refusal here says nothing of
   *  the devices: it is tried again the next night. */
  private async exchange(
    token: string,
  ): Promise<{ token: string; expiresAt: Date | null } | null> {
    try {
      const next = await this.meta.exchangeLogin(token);
      const info = await this.meta.inspectToken(next);
      if (!info.isValid || info.appId !== this.config.META_APP_ID) return null;
      return { token: next, expiresAt: info.expiresAt };
    } catch (error) {
      if (
        error instanceof MetaApiError ||
        error instanceof MetaUnreachableError
      ) {
        return null;
      }
      throw error;
    }
  }
}
