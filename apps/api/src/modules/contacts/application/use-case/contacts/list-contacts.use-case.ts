import { inject, injectable } from "tsyringe";
import type { ContactPageDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { ListContactsDTO } from "@modules/contacts/application/dto/contact.dto";
import type { IContactsRepository } from "@modules/contacts/domain/repository/contacts-repository.interface";
import { decodeCursor, encodeCursor } from "@shared/util/page-cursor";

export interface ListContactsInput extends ListContactsDTO {
  accountId: string;
}

/** The account's contacts that match the filter, the newest first, and how
 *  many match on every page. */
@injectable()
export class ListContactsUseCase {
  constructor(
    @inject(DI_TOKENS.ContactsRepository)
    private readonly contacts: IContactsRepository,
  ) {}

  async execute({
    accountId,
    cursor,
    search,
    ...filter
  }: ListContactsInput): Promise<ContactPageDTO> {
    const page = await this.contacts.list(accountId, {
      ...filter,
      search: search?.trim() || undefined,
      after: cursor ? decodeCursor(cursor) : undefined,
    });
    return {
      contacts: page.contacts.map((contact) => contact.toJSON()),
      nextCursor: page.next ? encodeCursor(page.next) : null,
      total: page.total,
    };
  }
}
