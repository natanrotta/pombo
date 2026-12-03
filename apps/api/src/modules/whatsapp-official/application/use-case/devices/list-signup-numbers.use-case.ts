import { inject, injectable } from "tsyringe";
import type { SignupNumberDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { MetaTokenService } from "@modules/whatsapp-official/application/service/meta-token.service";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import type { IMetaCloudApi } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

const MANAGEMENT = "whatsapp_business_management";
/** Nobody gives one login so many accounts. */
const MAX_ACCOUNTS = 20;

/**
 * The numbers that a login with Facebook reaches, for the person to pick one
 * when the login itself did not say which. Only the accounts that the person
 * chose in Meta's window: the token names them.
 */
@injectable()
export class ListSignupNumbersUseCase {
  constructor(
    @inject(DI_TOKENS.MetaCloudApi)
    private readonly meta: IMetaCloudApi,
    @inject(DI_TOKENS.MetaTokenService)
    private readonly tokens: MetaTokenService,
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
  ) {}

  async execute(accessToken: string): Promise<SignupNumberDTO[]> {
    this.official.assertEnabled();
    const info = await this.meta
      .inspectToken(accessToken)
      .catch((error: unknown): never => {
        throw this.tokens.translate(error, "inspect");
      });
    if (!info.isValid || info.appId !== this.config.META_APP_ID) {
      throw new BadRequestError(
        "Meta does not accept the token",
        undefined,
        ErrorCodes.OFFICIAL_TOKEN_INVALID,
      );
    }
    const wabaIds = (info.targets[MANAGEMENT] ?? []).slice(0, MAX_ACCOUNTS);
    const numbers: SignupNumberDTO[] = [];
    for (const businessId of wabaIds) {
      const phones = await this.meta
        .listPhoneNumbers(accessToken, businessId)
        .catch((error: unknown): never => {
          throw this.tokens.translate(error, "phone_numbers");
        });
      numbers.push(
        ...phones.map((phone) => ({
          businessId,
          phoneId: phone.id,
          displayPhoneNumber: phone.displayPhoneNumber,
          verifiedName: phone.verifiedName,
        })),
      );
    }
    return numbers;
  }
}
