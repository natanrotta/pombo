import { inject, injectable } from "tsyringe";
import type { BulkContactsResultDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { BulkContactsDTO } from "@modules/contacts/application/dto/contact.dto";
import { tagNotFound } from "@modules/contacts/application/service/contact-errors";
import { assertAccountTags } from "@modules/contacts/application/service/contact-input";
import type { IContactsRepository } from "@modules/contacts/domain/repository/contacts-repository.interface";
import type { ITagsRepository } from "@modules/contacts/domain/repository/tags-repository.interface";

export interface BulkContactsInput extends BulkContactsDTO {
  accountId: string;
}

/** One action on the contacts picked in the list. An id that is not a live
 *  contact of the account is ignored: the count says how many were reached. */
@injectable()
export class BulkContactsUseCase {
  constructor(
    @inject(DI_TOKENS.ContactsRepository)
    private readonly contacts: IContactsRepository,
    @inject(DI_TOKENS.TagsRepository)
    private readonly tags: ITagsRepository,
  ) {}

  async execute({
    accountId,
    contactIds,
    action,
    tagId,
  }: BulkContactsInput): Promise<BulkContactsResultDTO> {
    if (action === "delete") {
      return {
        affected: await this.contacts.bulkDelete(accountId, contactIds),
      };
    }
    // The schema asks for one with these actions.
    if (!tagId) throw tagNotFound();
    await assertAccountTags(this.tags, accountId, [tagId]);
    return {
      affected: await this.contacts.bulkTag(
        accountId,
        contactIds,
        action,
        tagId,
      ),
    };
  }
}
