import type {
  BulkContactsInput,
  BulkContactsResult,
  Contact,
  ContactListQuery,
  ContactPage,
  CreateContactInput,
  UpdateContactInput,
} from "@/modules/contacts/domain/entities/Contact";

export interface ContactRepository {
  /** A page of the contacts that match, the newest first. */
  list(query: ContactListQuery, signal?: AbortSignal): Promise<ContactPage>;
  create(input: CreateContactInput): Promise<Contact>;
  update(id: string, input: UpdateContactInput): Promise<Contact>;
  delete(id: string): Promise<void>;
  /** Adds or removes one tag on some contacts, or deletes them. */
  bulk(input: BulkContactsInput): Promise<BulkContactsResult>;
}
