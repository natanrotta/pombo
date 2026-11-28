import { inject, injectable } from "tsyringe";
import type { DevUserListItemDTO } from "@pombo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { IDevUserRepository } from "@modules/auth/domain/repository/dev-user-repository.interface";

/** Users offered by the local quick login. Reachable only through `/dev`. */
@injectable()
export class ListDevUsersUseCase {
  constructor(
    @inject(DI_TOKENS.DevUserRepository)
    private readonly devUserRepository: IDevUserRepository,
  ) {}

  async execute(): Promise<DevUserListItemDTO[]> {
    return this.devUserRepository.listActive();
  }
}
