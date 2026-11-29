import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { apiTokenCacheKey } from "@modules/account/application/service/api-token.generator";
import type { IApiTokenRepository } from "@modules/account/domain/repository/api-token-repository.interface";
import type { ICacheProvider } from "@shared/provider/cache-provider.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

export interface RevokeApiTokenInput {
  accountId: string;
  userId: string;
  tokenId: string;
}

/** Revokes a token and drops its cached access, so it stops at once. If Redis is
 *  down, it stops when the cache entry expires. */
@injectable()
export class RevokeApiTokenUseCase {
  constructor(
    @inject(DI_TOKENS.ApiTokenRepository)
    private readonly apiTokenRepository: IApiTokenRepository,
    @inject(DI_TOKENS.CacheProvider)
    private readonly cache: ICacheProvider,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute({
    accountId,
    userId,
    tokenId,
  }: RevokeApiTokenInput): Promise<void> {
    const tokenHash = await this.apiTokenRepository.revoke(accountId, tokenId);
    if (!tokenHash) {
      throw new NotFoundError(
        "API token not found",
        undefined,
        ErrorCodes.API_TOKEN_NOT_FOUND,
      );
    }
    this.logger.info({ accountId, userId, tokenId }, "api token revoked");
    // If this fails, the cache logs it and the entry ends with its TTL.
    await this.cache.delete(apiTokenCacheKey(tokenHash));
  }
}
