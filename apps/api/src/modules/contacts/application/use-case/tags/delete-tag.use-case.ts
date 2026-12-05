import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { tagNotFound } from "@modules/contacts/application/service/contact-errors";
import type { ITagsRepository } from "@modules/contacts/domain/repository/tags-repository.interface";

/** For good: the contacts lose it, and nothing else changes for them. */
@injectable()
export class DeleteTagUseCase {
  constructor(
    @inject(DI_TOKENS.TagsRepository)
    private readonly tags: ITagsRepository,
  ) {}

  async execute(accountId: string, id: string): Promise<void> {
    if (!(await this.tags.delete(accountId, id))) throw tagNotFound();
  }
}
