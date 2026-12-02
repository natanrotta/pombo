import { inject, injectable } from "tsyringe";
import { metaErrorRule } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { InstagramAccess } from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import type {
  IInstagramAccountsRepository,
  InstagramCredentials,
} from "@modules/instagram/domain/repository/instagram-accounts-repository.interface";
import { InstagramApiError } from "@modules/instagram/domain/value-object/instagram-error";
import {
  BadRequestError,
  NotFoundError,
  ServiceUnavailableError,
} from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

/** Meta's code for an access token that is not valid any more. */
const INVALID_TOKEN = 190;

/** Calls Meta for a device. What an error says about the device is saved, whoever
 *  ran into it, and a call that works again brings it back. */
@injectable()
export class InstagramApiService {
  constructor(
    @inject(DI_TOKENS.InstagramAccountsRepository)
    private readonly accounts: IInstagramAccountsRepository,
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  assertEnabled(): void {
    if (this.config.INSTAGRAM_ENABLED) return;
    throw new ServiceUnavailableError(
      "Instagram is not configured",
      undefined,
      ErrorCodes.INSTAGRAM_DISABLED,
    );
  }

  async credentials(
    accountId: string,
    deviceId: string,
  ): Promise<InstagramCredentials> {
    this.assertEnabled();
    return this.find(accountId, deviceId);
  }

  /** Even when Instagram is off. */
  async find(
    accountId: string,
    deviceId: string,
  ): Promise<InstagramCredentials> {
    const credentials = await this.accounts.findCredentials(
      accountId,
      deviceId,
    );
    if (credentials) return credentials;
    throw new NotFoundError(
      "Device not found",
      undefined,
      ErrorCodes.DEVICE_NOT_FOUND,
    );
  }

  /**
   * `accountWide` is a call about the account itself (the health check). Only
   * such a call may say a permission is missing: on one comment or one person,
   * Meta answers the same codes about that one thing, and the account is fine.
   */
  async call<R>(
    credentials: InstagramCredentials,
    work: (access: InstagramAccess) => Promise<R>,
    { accountWide = false }: { accountWide?: boolean } = {},
  ): Promise<R> {
    try {
      // Sealed with another key: for who uses it, the same as not having one.
      if (credentials.token === null) {
        throw new InstagramApiError(INVALID_TOKEN, null, null);
      }
      const result = await work({
        instagramId: credentials.instagramId,
        api: credentials.api,
        token: credentials.token,
      });
      if (credentials.status === "BLOCKED") {
        await this.save(credentials, () =>
          this.accounts.recoverInternal(credentials.deviceId),
        );
      }
      return result;
    } catch (error) {
      if (error instanceof InstagramApiError) {
        await this.save(credentials, () =>
          this.record(credentials, error, accountWide),
        );
      }
      throw error;
    }
  }

  /** What an error means while somebody types a token. */
  translateTokenError(error: unknown): unknown {
    if (!(error instanceof InstagramApiError)) return error;
    if (
      error.reason === "auth_invalid" ||
      error.reason === "permission_missing" ||
      error.reason === "invalid_request"
    ) {
      return new BadRequestError(
        "Meta does not accept the token for this account",
        undefined,
        ErrorCodes.INSTAGRAM_TOKEN_INVALID,
      );
    }
    return error;
  }

  /** What Meta answered matters more than keeping a note of it. */
  private async save(
    { deviceId }: InstagramCredentials,
    work: () => Promise<void>,
  ): Promise<void> {
    await work().catch((reason: unknown) => {
      this.logger.error(
        {
          deviceId,
          error: reason instanceof Error ? reason.name : "unknown",
        },
        "could not save the status of an Instagram device",
      );
    });
  }

  private async record(
    { deviceId }: InstagramCredentials,
    { reason, metaCode }: InstagramApiError,
    accountWide: boolean,
  ): Promise<void> {
    const { device: status, isOurs } = metaErrorRule(reason);
    const isAboutAccount = accountWide || reason !== "permission_missing";
    if (isOurs) {
      this.logger.error(
        { deviceId, reason, metaCode },
        "Meta refused something it should accept",
      );
    }
    if (status && isAboutAccount) {
      await this.accounts.setStatusInternal(deviceId, status, reason);
    }
  }
}
