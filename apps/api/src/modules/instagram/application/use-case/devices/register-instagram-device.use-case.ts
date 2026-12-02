import { randomBytes } from "node:crypto";
import { inject, injectable } from "tsyringe";
import type { RegisterDeviceResponseDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { RegisterInstagramDeviceDTO } from "@modules/instagram/application/dto/instagram.dto";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import type { IInstagramGraphApi } from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import type { IInstagramAccountsRepository } from "@modules/instagram/domain/repository/instagram-accounts-repository.interface";
import { INSTAGRAM_WEBHOOK_FIELDS } from "@modules/instagram/domain/value-object/instagram-webhook";
import { InternalError } from "@shared/error";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

/**
 * Creates an Instagram device, only after Meta confirms that the token reaches
 * the account. Then Meta is asked to call our webhook about it: a device that
 * would never receive anything is undone.
 */
@injectable()
export class RegisterInstagramDeviceUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramAccountsRepository)
    private readonly accounts: IInstagramAccountsRepository,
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
    { name, instagramId, token }: RegisterInstagramDeviceDTO,
  ): Promise<RegisterDeviceResponseDTO> {
    this.instagram.assertEnabled();
    const account = await this.graph
      .inspect(token, instagramId)
      .catch((error: unknown): never => {
        throw this.instagram.translateTokenError(error);
      });

    const webhookSecret = randomBytes(32).toString("hex");
    const id = await this.accounts.register({
      accountId,
      name,
      webhookSecret,
      instagramId,
      username: account.username,
      api: account.api,
      token,
      tokenExpiresAt: account.expiresAt,
    });
    try {
      await this.graph.subscribe(
        { instagramId, api: account.api, token },
        INSTAGRAM_WEBHOOK_FIELDS,
      );
    } catch (error) {
      await this.accounts.delete(accountId, id).catch((reason: unknown) => {
        this.logger.error(
          {
            deviceId: id,
            error: reason instanceof Error ? reason.name : "unknown",
          },
          "could not undo the registration of an Instagram device",
        );
        // Not Meta's error, which would say that there is no device.
        throw new InternalError("The device may have been created");
      });
      throw this.instagram.translateTokenError(error);
    }
    this.logger.info(
      { accountId, userId, deviceId: id },
      "Instagram device registered",
    );
    return { id, webhookSecret };
  }
}
