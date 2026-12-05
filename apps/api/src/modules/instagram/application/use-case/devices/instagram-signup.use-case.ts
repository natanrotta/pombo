import { inject, injectable } from "tsyringe";
import type { RegisterDeviceResponseDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { InstagramSignupDTO } from "@modules/instagram/application/dto/instagram.dto";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import { INSTAGRAM_SIGNUP_SESSION } from "@modules/instagram/application/use-case/devices/list-signup-instagram-accounts.use-case";
import { RegisterInstagramDeviceUseCase } from "@modules/instagram/application/use-case/devices/register-instagram-device.use-case";
import type { ICacheProvider } from "@shared/provider/cache-provider.interface";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";
import { BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { SealedSession } from "@shared/util/sealed-session";

/**
 * An account connected with the login with Facebook: the one picked from the
 * listing, with the system user's token that the listing kept (`signupId`).
 * From there every check of the registration runs.
 */
@injectable()
export class InstagramSignupUseCase {
  private readonly sessions: SealedSession;

  constructor(
    @inject(DI_TOKENS.InstagramApiService)
    private readonly instagram: InstagramApiService,
    @inject(RegisterInstagramDeviceUseCase)
    private readonly register: RegisterInstagramDeviceUseCase,
    @inject(DI_TOKENS.CacheProvider)
    cache: ICacheProvider,
    @inject(DI_TOKENS.CredentialsCipher)
    cipher: IContentCipher,
  ) {
    this.sessions = new SealedSession(cache, cipher, INSTAGRAM_SIGNUP_SESSION);
  }

  async execute(
    accountId: string,
    userId: string,
    { name, instagramId, signupId }: InstagramSignupDTO,
  ): Promise<RegisterDeviceResponseDTO> {
    this.instagram.assertEnabled();
    const token = await this.sessions.read(accountId, signupId);
    if (!token) {
      throw new BadRequestError(
        "The login kept for the signup expired",
        undefined,
        ErrorCodes.SIGNUP_SESSION_EXPIRED,
      );
    }
    const created = await this.register.execute(accountId, userId, {
      name,
      instagramId,
      token,
    });
    // Kept while it fails, to pick again; gone once used.
    await this.sessions.forget(accountId, signupId);
    return created;
  }
}
