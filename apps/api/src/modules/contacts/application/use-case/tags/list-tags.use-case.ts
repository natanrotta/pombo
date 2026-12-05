import { inject, injectable } from "tsyringe";
import type { TagWithCountDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { tagWithCountToJSON } from "@modules/contacts/domain/entity/tag.entity";
import type { ITagsRepository } from "@modules/contacts/domain/repository/tags-repository.interface";

/** The account's tags by label, each with how many live contacts have it. */
@injectable()
export class ListTagsUseCase {
  constructor(
    @inject(DI_TOKENS.TagsRepository)
    private readonly tags: ITagsRepository,
  ) {}

  async execute(accountId: string): Promise<TagWithCountDTO[]> {
    const tags = await this.tags.list(accountId);
    return tags.map(tagWithCountToJSON);
  }
}
