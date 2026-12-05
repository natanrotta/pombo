import { inject, injectable } from "tsyringe";
import type { SignupInstagramAccountsDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { ListSignupInstagramAccountsDTO } from "@modules/instagram/application/dto/instagram.dto";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import type { IInstagramGraphApi } from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import type { ICacheProvider } from "@shared/provider/cache-provider.interface";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import { BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { SealedSession } from "@shared/util/sealed-session";

/** Without them the login reads no account, or cannot answer a message. */
const REQUIRED_SCOPES = ["instagram_basic", "instagram_manage_messages"];

/** Where the login waits for the account the person picks. */
export const INSTAGRAM_SIGNUP_SESSION = "instagram-signup";

/**
 * The professional accounts that a login with Facebook reaches, for the person
 * to pick one: the accounts (or the Pages they are linked to) given in Meta's
 * window. The code becomes the system user's token, which does not expire,
 * and it stays here, sealed, under `signupId`: the browser never holds it.
 */
@injectable()
export class ListSignupInstagramAccountsUseCase {
  private readonly sessions: SealedSession;

  constructor(
    @inject(DI_TOKENS.InstagramGraphApi)
    private readonly graph: IInstagramGraphApi,
    @inject(DI_TOKENS.InstagramApiService)
    private readonly instagram: InstagramApiService,
    @inject(DI_TOKENS.CacheProvider)
    cache: ICacheProvider,
    @inject(DI_TOKENS.CredentialsCipher)
    cipher: IContentCipher,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {
    this.sessions = new SealedSession(cache, cipher, INSTAGRAM_SIGNUP_SESSION);
  }

  async execute(
    accountId: string,
    { code }: ListSignupInstagramAccountsDTO,
  ): Promise<SignupInstagramAccountsDTO> {
    this.instagram.assertEnabled();
    const translate = (error: unknown): never => {
      throw this.instagram.translateTokenError(error);
    };
    const token = await this.graph.exchangeLogin(code).catch(translate);
    // Every login of a business gives the same system user, with the
    // permissions of the last configuration it went through: one without
    // Instagram's finds nothing, and saying only that would hide why.
    const scopes = await this.graph.loginScopes(token).catch(translate);
    const missing = REQUIRED_SCOPES.filter((scope) => !scopes.includes(scope));
    if (scopes.length > 0 && missing.length > 0) {
      // The names of the permissions, which are no secret, say why.
      this.logger.warn(
        { why: "permissions_missing", granted: scopes, missing },
        "instagram signup refused",
      );
      throw new BadRequestError(
        "The login did not give Instagram's permissions",
        undefined,
        ErrorCodes.SIGNUP_PERMISSIONS_MISSING,
      );
    }
    const accounts = await this.graph.listLoginAccounts(token).catch(translate);
    const signupId = await this.sessions.save(accountId, token);
    return { signupId, accounts };
  }
}
