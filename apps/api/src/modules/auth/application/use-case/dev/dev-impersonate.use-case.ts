import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { IUserRepository } from "@modules/user/domain/repository/user-repository.interface";
import { IJwtProvider } from "@shared/provider";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { AuthProfileBuilder } from "@modules/auth/application/service/auth-profile.builder";
import { AuthSessionResult } from "../../dto/auth.dto";

/**
 * Opens a real session for any active user with NO password check. It must only
 * ever be reachable through the local-only `/dev` router.
 */
@injectable()
export class DevImpersonateUseCase {
  constructor(
    @inject(DI_TOKENS.UserRepository)
    private readonly userRepository: IUserRepository,
    @inject(DI_TOKENS.JwtProvider)
    private readonly jwtProvider: IJwtProvider,
    @inject(DI_TOKENS.AuthProfileBuilder)
    private readonly profileBuilder: AuthProfileBuilder,
  ) {}

  async execute(userId: string): Promise<AuthSessionResult> {
    const user = await this.userRepository.findById(userId);

    if (!user || !user.isActive) {
      throw new NotFoundError(
        "User not found",
        undefined,
        ErrorCodes.USER_NOT_FOUND,
      );
    }

    const { token, refreshToken, tokenExpiresAt, refreshTokenExpiresAt } =
      this.jwtProvider.generateTokenPair({
        userId: user.id,
        tokenVersion: user.tokenVersion,
      });

    await this.userRepository.setTokenData(user.id, {
      tokenExpiresAt,
      refreshTokenHash: this.jwtProvider.hashRefreshToken(refreshToken),
      refreshTokenExpiresAt,
    });

    return {
      user: this.profileBuilder.buildProfile(user),
      token,
      refreshToken,
    };
  }
}
