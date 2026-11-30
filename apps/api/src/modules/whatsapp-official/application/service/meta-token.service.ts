import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IMetaCloudApi } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import { MetaApiError } from "@modules/whatsapp-official/domain/value-object/meta-error";
import { type AppError, BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { AppConfig } from "@shared/provider/app-config.interface";

const REQUIRED_SCOPES = [
  "whatsapp_business_management",
  "whatsapp_business_messaging",
];

/** Checks a token before it is saved. */
@injectable()
export class MetaTokenService {
  constructor(
    @inject(DI_TOKENS.MetaCloudApi)
    private readonly meta: IMetaCloudApi,
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
  ) {}

  /** It has to come from our app, whose secret signs the webhooks, and reach the
   *  account. Returns when it expires. */
  async verify(token: string, wabaId: string): Promise<Date | null> {
    const info = await this.meta
      .inspectToken(token)
      .catch((error: unknown): never => {
        throw this.translate(error);
      });
    if (!info.isValid || info.appId !== this.config.META_APP_ID) {
      throw invalidToken();
    }
    // Meta only lists the accounts when the token is limited to some. Whoever
    // calls this then asks Meta for the account itself, which is the real check.
    const canReach = REQUIRED_SCOPES.every(
      (scope) =>
        info.scopes.includes(scope) &&
        (info.targets[scope]?.includes(wabaId) ?? true),
    );
    if (!canReach) throw noAccess();
    return info.expiresAt;
  }

  /** What an error means while somebody types the credentials. */
  translate(error: unknown): unknown {
    if (!(error instanceof MetaApiError)) return error;
    switch (error.reason) {
      case "auth_invalid":
        return invalidToken();
      case "permission_missing":
      case "invalid_request": // an id that the token cannot see
        return noAccess();
      default:
        return error;
    }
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
