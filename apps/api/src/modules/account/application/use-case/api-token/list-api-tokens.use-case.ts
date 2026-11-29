import { inject, injectable } from "tsyringe";
import type { ApiTokenDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IApiTokenRepository } from "@modules/account/domain/repository/api-token-repository.interface";

/** The active tokens of the account, without their secrets. */
@injectable()
export class ListApiTokensUseCase {
  constructor(
    @inject(DI_TOKENS.ApiTokenRepository)
    private readonly apiTokenRepository: IApiTokenRepository,
  ) {}

  async execute(accountId: string): Promise<ApiTokenDTO[]> {
    const tokens = await this.apiTokenRepository.list(accountId);
    return tokens.map((token) => token.toJSON());
  }
}
