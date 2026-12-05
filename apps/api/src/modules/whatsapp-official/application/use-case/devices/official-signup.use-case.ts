import { inject, injectable } from "tsyringe";
import type { RegisterDeviceResponseDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { OfficialSignupDTO } from "@modules/whatsapp-official/application/dto/official-device.dto";
import { MetaTokenService } from "@modules/whatsapp-official/application/service/meta-token.service";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import { OFFICIAL_SIGNUP_SESSION } from "@modules/whatsapp-official/application/use-case/devices/list-signup-numbers.use-case";
import { RegisterOfficialDeviceUseCase } from "@modules/whatsapp-official/application/use-case/devices/register-official-device.use-case";
import type { IMetaCloudApi } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import type { ICacheProvider } from "@shared/provider/cache-provider.interface";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";
import { BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { SealedSession } from "@shared/util/sealed-session";

/**
 * A number connected with the login with Facebook (embedded signup): with the
 * login's code, when Meta's window said which number, or with the login kept by
 * the listing (`signupId`). The code becomes the system user's token, which
 * does not expire. From there every check of the registration runs.
 */
@injectable()
export class OfficialSignupUseCase {
  private readonly sessions: SealedSession;

  constructor(
    @inject(DI_TOKENS.MetaCloudApi)
    private readonly meta: IMetaCloudApi,
    @inject(DI_TOKENS.MetaTokenService)
    private readonly tokens: MetaTokenService,
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
    @inject(RegisterOfficialDeviceUseCase)
    private readonly register: RegisterOfficialDeviceUseCase,
    @inject(DI_TOKENS.CacheProvider)
    cache: ICacheProvider,
    @inject(DI_TOKENS.CredentialsCipher)
    cipher: IContentCipher,
  ) {
    this.sessions = new SealedSession(cache, cipher, OFFICIAL_SIGNUP_SESSION);
  }

  async execute(
    accountId: string,
    userId: string,
    dto: OfficialSignupDTO,
  ): Promise<RegisterDeviceResponseDTO> {
    this.official.assertEnabled();
    const token =
      "code" in dto
        ? await this.meta
            .exchangeLogin(dto.code)
            .catch((error: unknown): never => {
              throw this.tokens.translate(error, "exchange");
            })
        : await this.sessions.read(accountId, dto.signupId);
    if (!token) {
      throw new BadRequestError(
        "The login kept for the signup expired",
        undefined,
        ErrorCodes.SIGNUP_SESSION_EXPIRED,
      );
    }
    const created = await this.register.execute(accountId, userId, {
      name: dto.name,
      token,
      businessId: dto.businessId,
      phoneId: dto.phoneId,
    });
    // Kept while it fails, to pick again; gone once used.
    if ("signupId" in dto) await this.sessions.forget(accountId, dto.signupId);
    return created;
  }
}
