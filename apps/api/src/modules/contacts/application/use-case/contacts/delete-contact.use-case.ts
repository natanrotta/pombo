import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { contactNotFound } from "@modules/contacts/application/service/contact-errors";
import type { IContactsRepository } from "@modules/contacts/domain/repository/contacts-repository.interface";

/** Soft delete: an import with its e-mail or phone brings it back. */
@injectable()
export class DeleteContactUseCase {
  constructor(
    @inject(DI_TOKENS.ContactsRepository)
    private readonly contacts: IContactsRepository,
  ) {}

  async execute(accountId: string, id: string): Promise<void> {
    if (!(await this.contacts.softDelete(accountId, id))) {
      throw contactNotFound();
    }
  }
}
