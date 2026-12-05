import { z } from "zod";
import {
  CONTACT_BULK_ACTIONS,
  CONTACT_EMAIL_FILTERS,
  MAX_CONTACTS_PER_BATCH,
  TAG_MATCHES,
} from "@pingo/shared-types";

const unique = <T>(values: T[]): T[] => [...new Set(values)];

export const MAX_CONTACT_NAME = 120;
/** More than any screen picks: a list of tags is a few. */
const MAX_TAGS = 50;

/** Stored and compared in lower case. */
export const emailField = z.string().trim().toLowerCase().max(254).email();
const nameField = z.string().trim().min(1).max(MAX_CONTACT_NAME);
/** Read into E.164 by the use case: an impossible number is a 422 with its own
 *  code, not a schema error. */
const phoneField = z
  .object({
    number: z.string().trim().min(1).max(40),
    country: z.string().trim().length(2).optional(),
  })
  .strict();
const tagIdsField = z.array(z.string().uuid()).max(MAX_TAGS).transform(unique);
/** An ISO 8601 instant, with its offset (the browser's day starts at its own
 *  midnight). */
const instantField = z
  .string()
  .datetime({ offset: true })
  .transform((value) => new Date(value));

export const ListContactsDTOSchema = z
  .object({
    search: z.string().trim().max(100).optional(),
    // Repeated ids would never match "all", which counts them.
    tagIds: z
      .array(z.string().uuid())
      .min(1)
      .max(MAX_TAGS)
      .transform(unique)
      .optional(),
    tagMatch: z.enum(TAG_MATCHES).default("any"),
    email: z.enum(CONTACT_EMAIL_FILTERS).default("any"),
    createdFrom: instantField.optional(),
    createdTo: instantField.optional(),
    cursor: z.string().max(100).optional(),
    limit: z.number().int().min(1).max(100).default(50),
  })
  .strict();

export type ListContactsDTO = z.infer<typeof ListContactsDTOSchema>;

export const CreateContactDTOSchema = z
  .object({
    name: nameField,
    email: emailField.optional(),
    phone: phoneField.optional(),
    tagIds: tagIdsField.optional(),
  })
  .strict();

export type CreateContactDTO = z.infer<typeof CreateContactDTOSchema>;

export const UpdateContactDTOSchema = z
  .object({
    name: nameField.optional(),
    email: emailField.nullable().optional(),
    phone: phoneField.nullable().optional(),
    tagIds: tagIdsField.optional(),
  })
  .strict();

export type UpdateContactDTO = z.infer<typeof UpdateContactDTOSchema>;

export const BulkContactsDTOSchema = z
  .object({
    contactIds: z
      .array(z.string().uuid())
      .min(1)
      .max(MAX_CONTACTS_PER_BATCH)
      .transform(unique),
    action: z.enum(CONTACT_BULK_ACTIONS),
    tagId: z.string().uuid().optional(),
  })
  .strict()
  .refine((body) => body.action === "delete" || body.tagId !== undefined, {
    message: "tagId is required to add or remove a tag",
    path: ["tagId"],
  });

export type BulkContactsDTO = z.infer<typeof BulkContactsDTOSchema>;

/** One line of an import, read loosely: the use case checks each field and
 *  rejects the line, not the batch. The bounds only keep a request small. */
const ImportRowSchema = z
  .object({
    name: z.string().max(500).optional(),
    email: z.string().max(500).optional(),
    phone: z.string().max(40).optional(),
    country: z.string().max(10).optional(),
    tags: z.array(z.string().max(100)).max(100).optional(),
  })
  .strict();

/** An import through the MCP or the public API. */
export const ImportContactsDTOSchema = z
  .object({
    contacts: z.array(ImportRowSchema).min(1).max(MAX_CONTACTS_PER_BATCH),
  })
  .strict();

export type ImportContactsDTO = z.infer<typeof ImportContactsDTOSchema>;

/** Adds or removes one tag on some contacts (no delete through a token). */
export const TagContactsDTOSchema = z
  .object({
    contactIds: z
      .array(z.string().uuid())
      .min(1)
      .max(MAX_CONTACTS_PER_BATCH)
      .transform(unique),
    action: z.enum(["addTag", "removeTag"]),
    tagId: z.string().uuid(),
  })
  .strict();

export type TagContactsDTO = z.infer<typeof TagContactsDTOSchema>;
