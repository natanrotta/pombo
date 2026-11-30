import { DevImpersonateUseCase } from "./dev-impersonate.use-case";
import { mockJwtProvider, mockUserRepository } from "@test/mocks";
import { makeUser } from "@test/factories";
import { AuthProfileBuilder } from "@modules/auth/application/service/auth-profile.builder";
import { ErrorCodes } from "@shared/error/error-codes";

describe("DevImpersonateUseCase", () => {
  let sut: DevImpersonateUseCase;
  let userRepository: ReturnType<typeof mockUserRepository>;
  let jwtProvider: ReturnType<typeof mockJwtProvider>;

  beforeEach(() => {
    userRepository = mockUserRepository();
    jwtProvider = mockJwtProvider();
    jwtProvider.generateTokenPair.mockReturnValue({
      token: "access-token",
      refreshToken: "refresh-token",
      tokenExpiresAt: new Date(),
      refreshTokenExpiresAt: new Date(),
    });
    jwtProvider.hashRefreshToken.mockReturnValue("refresh-hash");
    sut = new DevImpersonateUseCase(
      userRepository,
      jwtProvider,
      new AuthProfileBuilder(),
    );
  });

  it("opens a session without a password and stores only the refresh hash", async () => {
    const user = makeUser({ password: null });
    userRepository.findById.mockResolvedValue(user);

    const result = await sut.execute(user.id);

    expect(jwtProvider.generateTokenPair).toHaveBeenCalledWith({
      userId: user.id,
      tokenVersion: user.tokenVersion,
    });
    expect(userRepository.setTokenData).toHaveBeenCalledWith(
      user.id,
      expect.objectContaining({ refreshTokenHash: "refresh-hash" }),
    );
    expect(result).toMatchObject({
      user: { id: user.id },
      token: "access-token",
      refreshToken: "refresh-token",
    });
  });

  it("answers USER_NOT_FOUND for an unknown user", async () => {
    userRepository.findById.mockResolvedValue(null);

    await expect(sut.execute("missing")).rejects.toMatchObject({
      code: ErrorCodes.USER_NOT_FOUND,
    });
    expect(userRepository.setTokenData).not.toHaveBeenCalled();
  });

  it("refuses a user that is not active", async () => {
    userRepository.findById.mockResolvedValue(makeUser({ status: "PENDING" }));

    await expect(sut.execute("user-1")).rejects.toMatchObject({
      code: ErrorCodes.USER_NOT_FOUND,
    });
    expect(jwtProvider.generateTokenPair).not.toHaveBeenCalled();
  });
});
