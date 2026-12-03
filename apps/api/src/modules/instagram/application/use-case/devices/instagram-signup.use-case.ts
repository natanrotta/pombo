import { inject, injectable } from "tsyringe";
import type { RegisterDeviceResponseDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { InstagramSignupDTO } from "@modules/instagram/application/dto/instagram.dto";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import { RegisterInstagramDeviceUseCase } from "@modules/instagram/application/use-case/devices/register-instagram-device.use-case";
import type { IInstagramGraphApi } from "@modules/instagram/domain/provider/instagram-graph-api.interface";

/**
 * An account connected with the login with Facebook. The login's token, which
 * lasts an hour or two, becomes one of 60 days, and from there it is the same
 * as the form: every check of the registration still runs.
 */
@injectable()
export class InstagramSignupUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramGraphApi)
    private readonly graph: IInstagramGraphApi,
    @inject(DI_TOKENS.InstagramApiService)
    private readonly instagram: InstagramApiService,
    @inject(RegisterInstagramDeviceUseCase)
    private readonly register: RegisterInstagramDeviceUseCase,
  ) {}

  async execute(
    accountId: string,
    userId: string,
    { name, instagramId, accessToken }: InstagramSignupDTO,
  ): Promise<RegisterDeviceResponseDTO> {
    this.instagram.assertEnabled();
    const token = await this.graph
      .exchangeLogin(accessToken)
      .catch((error: unknown): never => {
        throw this.instagram.translateTokenError(error);
      });
    return this.register.execute(accountId, userId, {
      name,
      instagramId,
      token,
    });
  }
}
