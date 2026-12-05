import { httpClient } from "@/core/http/httpClient";
import type { ContactRepository } from "@/modules/contacts/domain/repositories/ContactRepository";
import type {
  BulkContactsInput,
  BulkContactsResult,
  Contact,
  ContactListQuery,
  ContactPage,
  CreateContactInput,
  UpdateContactInput,
} from "@/modules/contacts/domain/entities/Contact";

export class HttpContactRepository implements ContactRepository {
  list(query: ContactListQuery, signal?: AbortSignal): Promise<ContactPage> {
    // A POST: the filter carries lists of ids, too long for a query string.
    return httpClient.post<ContactListQuery, ContactPage>(
      "/contacts/list",
      query,
      { signal },
    );
  }

  create(input: CreateContactInput): Promise<Contact> {
    return httpClient.post<CreateContactInput, Contact>("/contacts", input);
  }

  update(id: string, input: UpdateContactInput): Promise<Contact> {
    return httpClient.patch<UpdateContactInput, Contact>(
      `/contacts/${id}`,
      input,
    );
  }

  delete(id: string): Promise<void> {
    return httpClient.delete<never, void>(`/contacts/${id}`);
  }

  bulk(input: BulkContactsInput): Promise<BulkContactsResult> {
    return httpClient.post<BulkContactsInput, BulkContactsResult>(
      "/contacts/bulk",
      input,
    );
  }
}
