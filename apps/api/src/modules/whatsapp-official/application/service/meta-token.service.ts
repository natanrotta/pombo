import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IMetaCloudApi } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import { MetaApiError } from "@modules/whatsapp-official/domain/value-object/meta-error";
import { type AppError, BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

const REQUIRED_SCOPES = [
  "whatsapp_business_management",
  "whatsapp_business_messaging",
];

/** The question that Meta refused: the login's code, the token alone, or the
 *  account with it. */
export type TokenCheckStep =
  "exchange" | "inspect" | "phone_numbers" | "subscribe";

/** Checks a token before it is saved. */
@injectable()
export class MetaTokenService {
  constructor(
    @inject(DI_TOKENS.MetaCloudApi)
    private readonly meta: IMetaCloudApi,
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  /** It has to come from our app, whose secret signs the webhooks, and reach the
   *  account. Returns when it expires. */
  async verify(token: string, wabaId: string): Promise<Date | null> {
    const info = await this.meta
      .inspectToken(token)
      .catch((error: unknown): never => {
        throw this.translate(error, "inspect");
      });
    if (!info.isValid || info.appId !== this.config.META_APP_ID) {
      this.refused(info.isValid ? "another_app" : "not_valid");
      throw invalidToken();
    }
    // What Meta lists is a shortcut, not the check: whoever calls this then asks
    // Meta for the account itself. A list with a permission missing answers
    // right away. An empty one says nothing, so the question goes to Meta. And
    // Meta only names the accounts when the token is limited to some.
    const listsScopes = info.scopes.length > 0;
    const missing = REQUIRED_SCOPES.filter(
      (scope) => listsScopes && !info.scopes.includes(scope),
    );
    const outOfReach = REQUIRED_SCOPES.filter(
      (scope) => !(info.targets[scope]?.includes(wabaId) ?? true),
    );
    if (missing.length > 0 || outOfReach.length > 0) {
      this.refused("no_access", { missing, outOfReach });
      throw noAccess();
    }
    return info.expiresAt;
  }

  /** The token of a login with Facebook: a code is exchanged for the system
   *  user's, and a person's short token is extended to the long one. */
  async fromLogin(
    proof: { code: string } | { accessToken: string },
  ): Promise<string> {
    const asked =
      "code" in proof
        ? this.meta.exchangeLogin(proof.code)
        : this.meta.extendToken(proof.accessToken);
    return asked.catch((error: unknown): never => {
      throw this.translate(error, "exchange");
    });
  }

  /** What an error means while somebody types the credentials. */
  translate(error: unknown, during: TokenCheckStep): unknown {
    if (!(error instanceof MetaApiError)) return error;
    const context = {
      during,
      metaCode: error.metaCode,
      ...(error.metaSubcode !== null && { metaSubcode: error.metaSubcode }),
    };
    switch (error.reason) {
      case "auth_invalid":
        this.refused("meta_refused", context);
        return invalidToken();
      case "permission_missing":
        this.refused("meta_refused", context);
        return noAccess();
      case "invalid_request":
        this.refused("meta_refused", context);
        // Inspecting a token names no account: what Meta does not accept there
        // is the token itself, one of another app. With an account, it is an id
        // that the token cannot see.
        return during === "inspect" || during === "exchange"
          ? invalidToken()
          : noAccess();
      default:
        return error;
    }
  }

  /** Why, for whoever reads the log: the screen only says which field. Never
   *  the token, an id, or what Meta wrote. */
  private refused(why: string, context: Record<string, unknown> = {}): void {
    this.logger.warn({ why, ...context }, "official token refused");
  }
}

const invalidToken = (): AppError =>
  new BadRequestError(
    "Meta does not accept the token",
    undefined,
    ErrorCodes.OFFICIAL_TOKEN_INVALID,
  );

const noAccess = (): AppError =>
  new BadRequestError(
    "The token cannot use this account",
    undefined,
    ErrorCodes.OFFICIAL_TOKEN_NO_ACCESS,
  );
