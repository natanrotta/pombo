import { inject, injectable } from "tsyringe";
import type { ContactDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { CreateContactDTO } from "@modules/contacts/application/dto/contact.dto";
import { contactNeedsEmailOrPhone } from "@modules/contacts/application/service/contact-errors";
import {
  assertAccountTags,
  readPhone,
} from "@modules/contacts/application/service/contact-input";
import type { IContactsRepository } from "@modules/contacts/domain/repository/contacts-repository.interface";
import type { ITagsRepository } from "@modules/contacts/domain/repository/tags-repository.interface";

export interface CreateContactInput extends CreateContactDTO {
  accountId: string;
}

/** A contact typed in the dashboard. It needs a way to be reached: an e-mail
 *  or a phone. */
@injectable()
export class CreateContactUseCase {
  constructor(
    @inject(DI_TOKENS.ContactsRepository)
    private readonly contacts: IContactsRepository,
    @inject(DI_TOKENS.TagsRepository)
    private readonly tags: ITagsRepository,
  ) {}

  async execute({
    accountId,
    name,
    email,
    phone,
    tagIds = [],
  }: CreateContactInput): Promise<ContactDTO> {
    if (!email && !phone) throw contactNeedsEmailOrPhone();
    const read = phone ? readPhone(phone) : null;
    await assertAccountTags(this.tags, accountId, tagIds);
    const contact = await this.contacts.create({
      accountId,
      name,
      nameSource: "USER",
      email: email ?? null,
      phone: read,
      tagIds,
      source: "MANUAL",
    });
    return contact.toJSON();
  }
}
