import { inject, injectable } from "tsyringe";
import type { RegisterDeviceResponseDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { InstagramLoginSignupDTO } from "@modules/instagram/application/dto/instagram.dto";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import { RegisterInstagramDeviceUseCase } from "@modules/instagram/application/use-case/devices/register-instagram-device.use-case";
import type { IInstagramGraphApi } from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import { ServiceUnavailableError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { AppConfig } from "@shared/provider/app-config.interface";

/**
 * An account connected with Instagram's own login (Instagram API with
 * Instagram Login): the one for an account with no Facebook Page. The code
 * becomes a token of 60 days of graph.instagram.com, which names the account,
 * and from there it is the same as the form.
 */
@injectable()
export class InstagramLoginSignupUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramGraphApi)
    private readonly graph: IInstagramGraphApi,
    @inject(DI_TOKENS.InstagramApiService)
    private readonly instagram: InstagramApiService,
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
    @inject(RegisterInstagramDeviceUseCase)
    private readonly register: RegisterInstagramDeviceUseCase,
  ) {}

  async execute(
    accountId: string,
    userId: string,
    { name, code, redirectUri }: InstagramLoginSignupDTO,
  ): Promise<RegisterDeviceResponseDTO> {
    this.instagram.assertEnabled();
    if (!this.config.INSTAGRAM_APP_ID || !this.config.INSTAGRAM_APP_SECRET) {
      throw new ServiceUnavailableError(
        "Instagram's login is not configured",
        undefined,
        ErrorCodes.INSTAGRAM_DISABLED,
      );
    }
    const account = await this.graph
      .exchangeInstagramLogin(code, redirectUri)
      .catch((error: unknown): never => {
        throw this.instagram.translateTokenError(error);
      });
    return this.register.execute(accountId, userId, {
      name: name || account.username,
      instagramId: account.instagramId,
      token: account.token,
    });
  }
}
