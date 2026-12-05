/**
 * The contacts of the account and their tags. The wire contract is declared
 * once in `@pingo/shared-types`.
 */
import type {
  BulkContactsRequestDTO,
  BulkContactsResultDTO,
  ContactDTO,
  ContactPageDTO,
  CreateContactRequestDTO,
  CreateTagRequestDTO,
  ListContactsRequestDTO,
  TagDTO,
  TagWithCountDTO,
  UpdateContactRequestDTO,
  UpdateTagRequestDTO,
} from "@pingo/shared-types";

export type {
  ContactEmailFilter,
  ContactSource,
  TagColor,
  TagMatch,
} from "@pingo/shared-types";

export type Contact = ContactDTO;
export type ContactPage = ContactPageDTO;
export type ContactListQuery = ListContactsRequestDTO;
export type CreateContactInput = CreateContactRequestDTO;
export type UpdateContactInput = UpdateContactRequestDTO;
export type BulkContactsInput = BulkContactsRequestDTO;
export type BulkContactsResult = BulkContactsResultDTO;

export type Tag = TagDTO;
/** A tag and how many contacts have it. */
export type TagWithCount = TagWithCountDTO;
export type CreateTagInput = CreateTagRequestDTO;
export type UpdateTagInput = UpdateTagRequestDTO;

/** The filters of the list: everything of `ContactListQuery` but the page. */
export type ContactFilter = Required<
  Pick<ContactListQuery, "search" | "tagIds" | "tagMatch" | "email">
> & {
  createdFrom: string | null;
  createdTo: string | null;
};
