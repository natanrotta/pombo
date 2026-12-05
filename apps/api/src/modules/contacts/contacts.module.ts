import type { DependencyContainer } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IContactsRepository } from "@modules/contacts/domain/repository/contacts-repository.interface";
import type { ITagsRepository } from "@modules/contacts/domain/repository/tags-repository.interface";
import { PrismaContactsRepository } from "@modules/contacts/infrastructure/repository/prisma-contacts.repository";
import { PrismaTagsRepository } from "@modules/contacts/infrastructure/repository/prisma-tags.repository";

/** DI wiring for the contacts of an account and their tags. */
export function registerContactsModule(container: DependencyContainer): void {
  container.registerSingleton<IContactsRepository>(
    DI_TOKENS.ContactsRepository,
    PrismaContactsRepository,
  );
  container.registerSingleton<ITagsRepository>(
    DI_TOKENS.TagsRepository,
    PrismaTagsRepository,
  );
}
