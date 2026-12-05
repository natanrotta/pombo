// ------------------------------------------------------------------
// Contacts — the people of the account, with e-mail, phone and tags.
// ------------------------------------------------------------------

import type { ErrorCode } from "./error-codes.js";

/** The keys of the tag palette: the web picks the shade for each theme. */
export const TAG_COLORS = [
  "blue",
  "sky",
  "teal",
  "green",
  "purple",
  "pink",
  "red",
  "gray",
] as const;

export type TagColor = (typeof TAG_COLORS)[number];

export const CONTACT_SOURCES = ["CHANNEL", "MANUAL", "MCP", "API"] as const;

export type ContactSource = (typeof CONTACT_SOURCES)[number];

/** Contacts with any of the tags, or with all of them. */
export const TAG_MATCHES = ["any", "all"] as const;

export type TagMatch = (typeof TAG_MATCHES)[number];

export const CONTACT_EMAIL_FILTERS = ["any", "with", "without"] as const;

export type ContactEmailFilter = (typeof CONTACT_EMAIL_FILTERS)[number];

export const CONTACT_BULK_ACTIONS = ["addTag", "removeTag", "delete"] as const;

export type ContactBulkAction = (typeof CONTACT_BULK_ACTIONS)[number];

/** The most contacts one bulk action or one import takes. */
export const MAX_CONTACTS_PER_BATCH = 500;

export interface TagDTO {
  id: string;
  label: string;
  color: TagColor;
}

/** `GET /tags` item. */
export interface TagWithCountDTO extends TagDTO {
  /** Live contacts that have it. */
  contactCount: number;
}

export interface ContactPhoneDTO {
  /** `+5548991023381`. */
  e164: string;
  /** ISO 3166 region of the number (`BR`). */
  country: string;
  /** The digits after the country code. */
  nationalNumber: string;
}

export interface ContactDTO {
  id: string;
  name: string;
  email: string | null;
  phone: ContactPhoneDTO | null;
  tags: TagDTO[];
  source: ContactSource;
  createdAt: string;
  updatedAt: string;
}

/** A phone as typed, in any mask, and the country to read it in (BR when
 *  none). A number with `+` carries its own country. */
export interface ContactPhoneInputDTO {
  number: string;
  country?: string;
}

/** `POST /contacts/list` body. */
export interface ListContactsRequestDTO {
  /** Name, e-mail, or a piece of the phone in any format. */
  search?: string;
  tagIds?: string[];
  tagMatch?: TagMatch;
  email?: ContactEmailFilter;
  /** ISO 8601 instants with their offset: the browser's own day bounds. */
  createdFrom?: string;
  createdTo?: string;
  /** `nextCursor` of the previous page. */
  cursor?: string;
  limit?: number;
}

/** `POST /contacts/list` 200: the newest first. */
export interface ContactPageDTO {
  contacts: ContactDTO[];
  nextCursor: string | null;
  /** Contacts that match the filter, on every page. */
  total: number;
}

/** `POST /contacts` body. */
export interface CreateContactRequestDTO {
  name: string;
  email?: string;
  phone?: ContactPhoneInputDTO;
  tagIds?: string[];
}

/** `PATCH /contacts/:id` body: what is absent stays; `null` clears. */
export interface UpdateContactRequestDTO {
  name?: string;
  email?: string | null;
  phone?: ContactPhoneInputDTO | null;
  /** The whole set: the tags it does not name are taken off. */
  tagIds?: string[];
}

/** `POST /contacts/bulk` body. */
export interface BulkContactsRequestDTO {
  contactIds: string[];
  action: ContactBulkAction;
  /** For `addTag` and `removeTag`. */
  tagId?: string;
}

/** `POST /contacts/bulk` 200. */
export interface BulkContactsResultDTO {
  /** Contacts of the account that the action reached; the others are ignored. */
  affected: number;
}

/** `POST /tags` body. */
export interface CreateTagRequestDTO {
  label: string;
  color: TagColor;
}

/** `PATCH /tags/:id` body. */
export interface UpdateTagRequestDTO {
  label?: string;
  color?: TagColor;
}

/** One line of an import. A line needs an e-mail or a phone. */
export interface ImportContactRowDTO {
  name?: string;
  email?: string;
  phone?: string;
  /** ISO region to read the phone in (BR when none). */
  country?: string;
  /** Tag labels; the ones the account does not have are created. */
  tags?: string[];
}

export interface ImportContactRejectionDTO {
  /** Position of the line in the request. */
  index: number;
  code: ErrorCode;
}

/** A field of a line an import did not apply: the contact keeps its own. */
export type ImportContactKeptField = "name" | "phone";

export interface ImportContactKeptDTO {
  /** Position of the contact's first line in the request. */
  index: number;
  fields: ImportContactKeptField[];
}

/** New tags one import may create; the labels past it are ignored. */
export const MAX_NEW_TAGS_PER_IMPORT = 20;

export interface ImportContactsResultDTO {
  created: number;
  updated: number;
  rejected: ImportContactRejectionDTO[];
  /** Contacts whose name (given by a person) or phone was not the line's:
   *  the one already saved, or the one of the contact's first line. */
  kept: ImportContactKeptDTO[];
  /** New labels past `MAX_NEW_TAGS_PER_IMPORT`, not created nor applied (the
   *  first 100). Labels past 50 on one line are not read at all. */
  ignoredTags: string[];
}
