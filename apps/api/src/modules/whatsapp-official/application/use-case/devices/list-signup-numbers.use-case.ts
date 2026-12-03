import { inject, injectable } from "tsyringe";
import type { SignupNumberDTO, SignupNumbersDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { ListSignupNumbersDTO } from "@modules/whatsapp-official/application/dto/official-device.dto";
import { MetaTokenService } from "@modules/whatsapp-official/application/service/meta-token.service";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import type { IMetaCloudApi } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { ICacheProvider } from "@shared/provider/cache-provider.interface";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";
import { BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { SealedSession } from "@shared/util/sealed-session";

const MANAGEMENT = "whatsapp_business_management";
const MESSAGING = "whatsapp_business_messaging";
/** Nobody gives one login so many accounts. */
const MAX_ACCOUNTS = 20;
/** Where the login waits for the number the person picks. */
export const OFFICIAL_SIGNUP_SESSION = "official-signup";

/**
 * The numbers that a login with Facebook reaches, for the person to pick one
 * when the login itself did not say which. Only the accounts that the person
 * shared in Meta's window: the token names them, or (a system user's token)
 * Meta lists them. The code becomes a system
 * user's token, which does not expire, and it stays here, sealed, under
 * `signupId`: the browser never holds it.
 */
@injectable()
export class ListSignupNumbersUseCase {
  private readonly sessions: SealedSession;

  constructor(
    @inject(DI_TOKENS.MetaCloudApi)
    private readonly meta: IMetaCloudApi,
    @inject(DI_TOKENS.MetaTokenService)
    private readonly tokens: MetaTokenService,
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
    @inject(DI_TOKENS.CacheProvider)
    cache: ICacheProvider,
    @inject(DI_TOKENS.CredentialsCipher)
    cipher: IContentCipher,
  ) {
    this.sessions = new SealedSession(cache, cipher, OFFICIAL_SIGNUP_SESSION);
  }

  async execute(
    accountId: string,
    { code }: ListSignupNumbersDTO,
  ): Promise<SignupNumbersDTO> {
    this.official.assertEnabled();
    const token = await this.meta
      .exchangeLogin(code)
      .catch((error: unknown): never => {
        throw this.tokens.translate(error, "inspect");
      });
    const info = await this.meta
      .inspectToken(token)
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
    // Every login of a business gives the same system user, with the
    // permissions of the last configuration it went through: one without
    // WhatsApp's finds nothing, and saying only that would hide why.
    if ([MANAGEMENT, MESSAGING].some((scope) => !info.scopes.includes(scope))) {
      throw new BadRequestError(
        "The login did not give WhatsApp's permissions",
        undefined,
        ErrorCodes.SIGNUP_PERMISSIONS_MISSING,
      );
    }
    // A system user's token names no account: they are asked of Meta.
    const named = info.targets[MANAGEMENT] ?? [];
    const granted = named.length
      ? named
      : await this.meta
          .listGrantedAccounts(token)
          .catch((error: unknown): never => {
            throw this.tokens.translate(error, "inspect");
          });
    const wabaIds = granted.slice(0, MAX_ACCOUNTS);
    const numbers: SignupNumberDTO[] = [];
    for (const businessId of wabaIds) {
      const phones = await this.meta
        .listPhoneNumbers(token, businessId)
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
    const signupId = await this.sessions.save(accountId, token);
    return { signupId, numbers };
  }
}
