import { inject, injectable } from "tsyringe";
import type { SignupInstagramAccountDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import type { IInstagramGraphApi } from "@modules/instagram/domain/provider/instagram-graph-api.interface";

/**
 * The professional accounts that a login with Facebook reaches, for the person
 * to pick one: each through the Page it is linked to, among the Pages that the
 * person gave in Meta's window.
 */
@injectable()
export class ListSignupInstagramAccountsUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramGraphApi)
    private readonly graph: IInstagramGraphApi,
    @inject(DI_TOKENS.InstagramApiService)
    private readonly instagram: InstagramApiService,
  ) {}

  async execute(accessToken: string): Promise<SignupInstagramAccountDTO[]> {
    this.instagram.assertEnabled();
    return this.graph
      .listLoginAccounts(accessToken)
      .catch((error: unknown): never => {
        throw this.instagram.translateTokenError(error);
      });
  }
}
