import { inject, injectable } from "tsyringe";
import { metaErrorRule } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type {
  IOfficialAccountsRepository,
  OfficialCredentials,
} from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import { MetaApiError } from "@modules/whatsapp-official/domain/value-object/meta-error";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import { NotFoundError, ServiceUnavailableError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/** Meta's code for an access token that is not valid any more. */
const INVALID_TOKEN = 190;

/** Calls Meta for a device. What an error says about the device is saved, whoever
 *  ran into it. */
@injectable()
export class OfficialMetaService {
  constructor(
    @inject(DI_TOKENS.OfficialAccountsRepository)
    private readonly accounts: IOfficialAccountsRepository,
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  assertEnabled(): void {
    if (this.config.WHATSAPP_OFFICIAL_ENABLED) return;
    throw new ServiceUnavailableError(
      "The official WhatsApp API is not configured",
      undefined,
      ErrorCodes.OFFICIAL_DISABLED,
    );
  }

  async credentials(
    accountId: string,
    deviceId: string,
  ): Promise<OfficialCredentials> {
    this.assertEnabled();
    return this.find(accountId, deviceId);
  }

  /** Even when the official API is off. */
  async find(
    accountId: string,
    deviceId: string,
  ): Promise<OfficialCredentials> {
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

  async call<R>(
    credentials: OfficialCredentials,
    work: (token: string) => Promise<R>,
  ): Promise<R> {
    try {
      // Sealed with another key: for who uses it, the same as not having one.
      if (credentials.token === null) {
        throw new MetaApiError(INVALID_TOKEN, null);
      }
      return await work(credentials.token);
    } catch (error) {
      if (error instanceof MetaApiError) {
        // What Meta answered matters more than keeping a note of it.
        await this.record(credentials, error).catch((reason: unknown) => {
          this.logger.error(
            {
              deviceId: credentials.deviceId,
              error: reason instanceof Error ? reason.name : "unknown",
            },
            "could not save the status of an official device",
          );
        });
      }
      throw error;
    }
  }

  private async record(
    { deviceId }: OfficialCredentials,
    { reason, metaCode }: MetaApiError,
  ): Promise<void> {
    const { device: status, isOurs } = metaErrorRule(reason);
    if (isOurs) {
      this.logger.error(
        { deviceId, reason, metaCode },
        "Meta refused something it should accept",
      );
    }
    if (!status) return;
    // The token is of the whole account. What blocks, can be of one number.
    const devices =
      status === "CREDENTIALS_INVALID"
        ? await this.accounts.listSiblingsInternal(deviceId)
        : [deviceId];
    await this.accounts.setStatusInternal(devices, status, reason);
  }
}
