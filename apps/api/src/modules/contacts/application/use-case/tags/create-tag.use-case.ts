import { inject, injectable } from "tsyringe";
import type { TagDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { CreateTagDTO } from "@modules/contacts/application/dto/tag.dto";
import type { ITagsRepository } from "@modules/contacts/domain/repository/tags-repository.interface";

export interface CreateTagInput extends CreateTagDTO {
  accountId: string;
}

@injectable()
export class CreateTagUseCase {
  constructor(
    @inject(DI_TOKENS.TagsRepository)
    private readonly tags: ITagsRepository,
  ) {}

  async execute({ accountId, ...data }: CreateTagInput): Promise<TagDTO> {
    const tag = await this.tags.create(accountId, data);
    return tag.toJSON();
  }
}
