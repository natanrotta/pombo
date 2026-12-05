import type {
  ContactEmailFilter,
  ContactSource,
  TagMatch,
} from "@pingo/shared-types";
import type { PagePosition } from "@shared/util/page-cursor";
import type { Contact, ContactNameSource } from "../entity/contact.entity";
import type { Phone } from "../value-object/phone";

export interface ContactFilter {
  search?: string;
  tagIds?: string[];
  tagMatch: TagMatch;
  email: ContactEmailFilter;
  createdFrom?: Date;
  createdTo?: Date;
  after?: PagePosition;
  limit: number;
}

export interface ContactPage {
  contacts: Contact[];
  next: PagePosition | null;
  total: number;
}

export interface CreateContactData {
  accountId: string;
  name: string;
  nameSource: ContactNameSource;
  email: string | null;
  phone: Phone | null;
  tagIds: string[];
  source: ContactSource;
}

/** What is absent stays; `null` clears. */
export interface ContactChanges {
  name?: string;
  nameSource?: ContactNameSource;
  email?: string | null;
  phone?: Phone | null;
  /** The whole set. */
  tagIds?: string[];
  /** Added to the ones it has. */
  addTagIds?: string[];
  /** Brings a deleted contact back. */
  revive?: boolean;
}

export type ContactBulkTagAction = "addTag" | "removeTag";

/**
 * The e-mail is one live contact's per account (409 `CONTACT_EMAIL_TAKEN`), and
 * so is the phone (409 `CONTACT_PHONE_TAKEN`). A phone that only a deleted
 * contact still holds goes to whom asks for it.
 */
export interface IContactsRepository {
  list(accountId: string, filter: ContactFilter): Promise<ContactPage>;
  findById(accountId: string, id: string): Promise<Contact | null>;
  /** The contact an import line is about: the live one with the e-mail, else
   *  the one with the phone, else a deleted one with either. */
  findForImport(
    accountId: string,
    email: string | null,
    e164: string | null,
  ): Promise<Contact | null>;
  create(data: CreateContactData): Promise<Contact>;
  /** null when the account has no such live contact (or deleted one, with
   *  `revive`). */
  update(
    accountId: string,
    id: string,
    changes: ContactChanges,
  ): Promise<Contact | null>;
  softDelete(accountId: string, id: string): Promise<boolean>;
  /** Each returns how many of the account's live contacts it reached; the
   *  other ids are ignored. */
  bulkTag(
    accountId: string,
    ids: string[],
    action: ContactBulkTagAction,
    tagId: string,
  ): Promise<number>;
  bulkDelete(accountId: string, ids: string[]): Promise<number>;
}
