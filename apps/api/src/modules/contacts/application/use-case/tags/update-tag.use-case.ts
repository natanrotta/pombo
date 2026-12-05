import { inject, injectable } from "tsyringe";
import type { TagDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { UpdateTagDTO } from "@modules/contacts/application/dto/tag.dto";
import { tagNotFound } from "@modules/contacts/application/service/contact-errors";
import type { ITagsRepository } from "@modules/contacts/domain/repository/tags-repository.interface";

export interface UpdateTagInput extends UpdateTagDTO {
  accountId: string;
  id: string;
}

@injectable()
export class UpdateTagUseCase {
  constructor(
    @inject(DI_TOKENS.TagsRepository)
    private readonly tags: ITagsRepository,
  ) {}

  async execute({
    accountId,
    id,
    ...changes
  }: UpdateTagInput): Promise<TagDTO> {
    const tag = await this.tags.update(accountId, id, changes);
    if (!tag) throw tagNotFound();
    return tag.toJSON();
  }
}
