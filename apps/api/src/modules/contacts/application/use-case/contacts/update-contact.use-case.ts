import { inject, injectable } from "tsyringe";
import type { ContactDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { UpdateContactDTO } from "@modules/contacts/application/dto/contact.dto";
import {
  contactNeedsEmailOrPhone,
  contactNotFound,
} from "@modules/contacts/application/service/contact-errors";
import {
  assertAccountTags,
  readPhone,
} from "@modules/contacts/application/service/contact-input";
import type { IContactsRepository } from "@modules/contacts/domain/repository/contacts-repository.interface";
import type { ITagsRepository } from "@modules/contacts/domain/repository/tags-repository.interface";

export interface UpdateContactInput extends UpdateContactDTO {
  accountId: string;
  id: string;
}

/** What is absent stays; `null` clears. A name typed here is the user's: the
 *  channel no longer renames the contact. */
@injectable()
export class UpdateContactUseCase {
  constructor(
    @inject(DI_TOKENS.ContactsRepository)
    private readonly contacts: IContactsRepository,
    @inject(DI_TOKENS.TagsRepository)
    private readonly tags: ITagsRepository,
  ) {}

  async execute({
    accountId,
    id,
    name,
    email,
    phone,
    tagIds,
  }: UpdateContactInput): Promise<ContactDTO> {
    const current = await this.contacts.findById(accountId, id);
    if (!current) throw contactNotFound();
    const read = phone ? readPhone(phone) : phone;
    const emailAfter = email === undefined ? current.email : email;
    const phoneAfter = read === undefined ? current.phone : read;
    if (!emailAfter && !phoneAfter) throw contactNeedsEmailOrPhone();
    if (tagIds) await assertAccountTags(this.tags, accountId, tagIds);

    const renamed = name !== undefined && name !== current.name;
    const updated = await this.contacts.update(accountId, id, {
      ...(renamed ? { name, nameSource: "USER" as const } : {}),
      email,
      phone: read,
      tagIds,
    });
    // Deleted between the two statements.
    if (!updated) throw contactNotFound();
    return updated.toJSON();
  }
}
