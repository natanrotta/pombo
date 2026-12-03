import { inject, injectable } from "tsyringe";
import { type MetaErrorReason, metaErrorReason } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import type { IMetaCloudApi } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import type {
  IOfficialAccountsRepository,
  OfficialCredentials,
} from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import {
  MetaApiError,
  MetaUnreachableError,
} from "@modules/whatsapp-official/domain/value-object/meta-error";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

const DAY_MS = 24 * 60 * 60 * 1000;
/** A user's token lasts 60 days, and Meta gives a new one for one that is still
 *  valid. Once a week leaves a long margin, few calls, and several attempts
 *  before the end when Meta gives none. */
const RENEW_EVERY_MS = 7 * DAY_MS;

/** Asks Meta whether a number can send, and keeps a token that expires alive. */
@injectable()
export class CheckOfficialHealthUseCase {
  constructor(
    @inject(DI_TOKENS.OfficialAccountsRepository)
    private readonly accounts: IOfficialAccountsRepository,
    @inject(DI_TOKENS.MetaCloudApi)
    private readonly meta: IMetaCloudApi,
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute(deviceId: string, now = new Date()): Promise<void> {
    const credentials = await this.accounts.findCredentialsInternal(deviceId);
    if (!credentials) return; // deleted meanwhile
    try {
      const health = await this.official.call(credentials, (token) =>
        this.meta.getHealth(token, credentials.phoneNumberId),
      );
      await this.accounts.saveHealthInternal(deviceId, health, now);
      if (health.canSend === "BLOCKED") {
        await this.accounts.setStatusInternal(
          [deviceId],
          "BLOCKED",
          blockedReason(health.errorCode),
        );
      } else if (
        credentials.status === "BLOCKED" ||
        credentials.status === "CREDENTIALS_INVALID"
      ) {
        await this.accounts.recoverInternal(deviceId);
      }
      await this.renew(credentials, now);
    } catch (error) {
      // What Meta said is already saved. Without an answer, the next check will
      // have one: neither is a job to run again.
      if (
        error instanceof MetaApiError ||
        error instanceof MetaUnreachableError
      ) {
        return;
      }
      throw error;
    }
  }

  /** Only a token that expires (a user's one), that Meta has just accepted. One
   *  that Meta does not renew stays as it is: the device then shows that it is
   *  about to expire, for somebody to log in again. */
  private async renew(
    credentials: OfficialCredentials,
    now: Date,
  ): Promise<void> {
    const { officialAccountId, token, tokenExpiresAt, tokenCheckedAt } =
      credentials;
    if (!token || !tokenExpiresAt) return;
    if (now.getTime() - tokenCheckedAt.getTime() <= RENEW_EVERY_MS) return;
    const renewed = await this.exchange(token);
    // Meta may give the same token back, or one that ends no later.
    const isLater =
      renewed !== null &&
      (renewed.expiresAt === null || renewed.expiresAt > tokenExpiresAt);
    // False when another device of the same account got there first.
    const isSaved = await this.accounts.renewTokenInternal(
      officialAccountId,
      isLater ? renewed : null,
      tokenCheckedAt,
    );
    this.logger.info(
      { deviceId: credentials.deviceId, renewed: isLater && isSaved },
      "official token renewal",
    );
  }

  /** Null when Meta gives no token to trust. A refusal here says nothing of
   *  the device: the token it has was just accepted. */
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

/** The codes of the health check are its own, and most are not in the catalog. */
function blockedReason(code: number | null): MetaErrorReason {
  const reason = metaErrorReason(code);
  return reason === "unknown_error" ? "account_blocked" : reason;
}
