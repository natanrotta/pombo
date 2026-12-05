import { inject, injectable } from "tsyringe";
import type { ContactDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { contactNotFound } from "@modules/contacts/application/service/contact-errors";
import type { IContactsRepository } from "@modules/contacts/domain/repository/contacts-repository.interface";

@injectable()
export class GetContactUseCase {
  constructor(
    @inject(DI_TOKENS.ContactsRepository)
    private readonly contacts: IContactsRepository,
  ) {}

  async execute(accountId: string, id: string): Promise<ContactDTO> {
    const contact = await this.contacts.findById(accountId, id);
    if (!contact) throw contactNotFound();
    return contact.toJSON();
  }
}
