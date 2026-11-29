import { RevokeApiTokenUseCase } from "./revoke-api-token.use-case";
import { apiTokenCacheKey } from "@modules/account/application/service/api-token.generator";
import { makeApiTokenData } from "@modules/account/test/api-token.factory";
import { InMemoryApiTokenRepository } from "@modules/account/test/in-memory-api-token.repository";
import { mockCacheProvider, mockLoggerProvider } from "@test/mocks";
import { ErrorCodes } from "@shared/error/error-codes";

describe("RevokeApiTokenUseCase", () => {
  let tokens: InMemoryApiTokenRepository;
  let cache: ReturnType<typeof mockCacheProvider>;
  let sut: RevokeApiTokenUseCase;
  let tokenId: string;
  const logger = mockLoggerProvider();

  const revoke = (accountId = "a") =>
    sut.execute({ accountId, userId: "u", tokenId });

  beforeEach(async () => {
    tokens = new InMemoryApiTokenRepository();
    cache = mockCacheProvider();
    sut = new RevokeApiTokenUseCase(tokens, cache, logger);
    ({ id: tokenId } = await tokens.create(makeApiTokenData()));
  });

  it("revokes the token and drops its cached access", async () => {
    await revoke();
    expect(await tokens.findActiveByHash("hash")).toBeNull();
    expect(cache.delete).toHaveBeenCalledWith(apiTokenCacheKey("hash"));
  });

  it("never revokes another account's token, nor the same one twice", async () => {
    await expect(revoke("b")).rejects.toMatchObject({
      code: ErrorCodes.API_TOKEN_NOT_FOUND,
    });
    expect(cache.delete).not.toHaveBeenCalled();

    await revoke();
    await expect(revoke()).rejects.toMatchObject({
      code: ErrorCodes.API_TOKEN_NOT_FOUND,
    });
  });
});
