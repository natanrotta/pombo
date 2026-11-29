import { inject, injectable } from "tsyringe";
import type { CreateApiTokenResponseDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { CreateApiTokenDTO } from "@modules/account/application/dto/api-token.dto";
import { generateApiToken } from "@modules/account/application/service/api-token.generator";
import type { IApiTokenRepository } from "@modules/account/domain/repository/api-token-repository.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

export interface CreateApiTokenInput extends CreateApiTokenDTO {
  accountId: string;
  userId: string;
}

/**
 * Issues a token. The clear value is returned here and never again: only its
 * hash is stored (R22).
 *
 * `deviceIds` can only narrow what the token reaches. Every read is also scoped
 * by the account, so another account's device in the list grants nothing.
 */
@injectable()
export class CreateApiTokenUseCase {
  constructor(
    @inject(DI_TOKENS.ApiTokenRepository)
    private readonly apiTokenRepository: IApiTokenRepository,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute({
    accountId,
    userId,
    ...settings
  }: CreateApiTokenInput): Promise<CreateApiTokenResponseDTO> {
    const { token, tokenHash, tokenPrefix } = generateApiToken();
    const created = await this.apiTokenRepository.create({
      ...settings,
      accountId,
      tokenHash,
      tokenPrefix,
      createdByUserId: userId,
    });
    this.logger.info(
      { accountId, userId, tokenId: created.id, scopes: settings.scopes },
      "api token created",
    );
    return { token, apiToken: created.toJSON() };
  }
}
