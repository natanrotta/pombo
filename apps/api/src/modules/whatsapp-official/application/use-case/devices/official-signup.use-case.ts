import { inject, injectable } from "tsyringe";
import type { RegisterDeviceResponseDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { OfficialSignupDTO } from "@modules/whatsapp-official/application/dto/official-device.dto";
import { MetaTokenService } from "@modules/whatsapp-official/application/service/meta-token.service";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import { RegisterOfficialDeviceUseCase } from "@modules/whatsapp-official/application/use-case/devices/register-official-device.use-case";
import type { IMetaCloudApi } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";

/**
 * A number connected with the login with Facebook (embedded signup). What the
 * login gave becomes a token that lasts, and from there it is the same as the
 * form: every check of the registration still runs.
 */
@injectable()
export class OfficialSignupUseCase {
  constructor(
    @inject(DI_TOKENS.MetaCloudApi)
    private readonly meta: IMetaCloudApi,
    @inject(DI_TOKENS.MetaTokenService)
    private readonly tokens: MetaTokenService,
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
    @inject(RegisterOfficialDeviceUseCase)
    private readonly register: RegisterOfficialDeviceUseCase,
  ) {}

  async execute(
    accountId: string,
    userId: string,
    dto: OfficialSignupDTO,
  ): Promise<RegisterDeviceResponseDTO> {
    this.official.assertEnabled();
    const grant =
      "code" in dto ? { code: dto.code } : { accessToken: dto.accessToken };
    const token = await this.meta
      .exchangeLogin(grant)
      .catch((error: unknown): never => {
        throw this.tokens.translate(error, "inspect");
      });
    return this.register.execute(accountId, userId, {
      name: dto.name,
      token,
      businessId: dto.businessId,
      phoneId: dto.phoneId,
    });
  }
}
