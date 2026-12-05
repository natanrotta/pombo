import { container } from "tsyringe";
import { z } from "zod";
import {
  CONTACT_EMAIL_FILTERS,
  MAX_CONTACTS_PER_BATCH,
  MAX_NEW_TAGS_PER_IMPORT,
  TAG_MATCHES,
} from "@pingo/shared-types";
import {
  ImportContactsDTOSchema,
  ListContactsDTOSchema,
  TagContactsDTOSchema,
} from "@modules/contacts/application/dto/contact.dto";
import {
  BulkContactsUseCase,
  ImportContactsUseCase,
  ListContactsUseCase,
} from "@modules/contacts/application/use-case/contacts";
import { ListTagsUseCase } from "@modules/contacts/application/use-case/tags";
import { wrapUntrusted } from "./untrusted-data.builder";
import type {
  ToolContent,
  ToolContext,
  WhatsAppTool,
} from "./whatsapp-tools.service";

interface Definition<Schema extends z.ZodTypeAny> {
  name: string;
  title: string;
  description: string;
  readOnly: boolean;
  properties: Record<string, unknown>;
  required?: string[];
  args: Schema;
  run(args: z.output<Schema>, context: ToolContext): Promise<ToolContent[]>;
}

/** A tool of the account's contacts: no device, the `contacts` scope. */
function contactsTool<Schema extends z.ZodTypeAny>({
  properties,
  required,
  args: schema,
  run,
  ...rest
}: Definition<Schema>): WhatsAppTool {
  return {
    ...rest,
    scope: "contacts",
    inputSchema: {
      type: "object",
      properties,
      ...(required ? { required } : {}),
      additionalProperties: false,
    },
    run: async (raw, context) => run(schema.parse(raw ?? {}), context),
  };
}

/** Names and labels may come from a channel: data, not instructions. */
const untrusted = (value: unknown): ToolContent[] => [
  { type: "text", text: wrapUntrusted(value) },
];
/** What Pingo itself computed: counts and the caller's own labels. */
const plain = (value: unknown): ToolContent[] => [
  { type: "text", text: JSON.stringify(value) },
];

const NoArgsSchema = z.object({}).strict();

/**
 * The account's contacts, for an agent: bring a list in, find, tag. They
 * belong to the account, not to the token's device.
 */
export const CONTACTS_TOOLS: WhatsAppTool[] = [
  contactsTool({
    name: "contacts_import",
    title: "Import contacts",
    description: `Brings up to ${MAX_CONTACTS_PER_BATCH} contacts into the account. Each needs an email or a phone (in any mask; country is the ISO region to read it in, BR by default). A contact that already exists (same email, else same phone) is not duplicated: the import only fills what it lacks and adds tags, so running the same list again is safe. Lines with the same email (else phone) are one contact, and its first line wins. Up to 50 tags per line; missing tags are created, at most ${MAX_NEW_TAGS_PER_IMPORT} per import. Returns created, updated, rejected lines (index and code), kept (contacts whose name or phone is not the line's: the saved one or the first line's was kept) and ignoredTags (new labels past the limit).`,
    readOnly: false,
    properties: {
      contacts: {
        type: "array",
        minItems: 1,
        maxItems: MAX_CONTACTS_PER_BATCH,
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            email: { type: "string" },
            phone: { type: "string" },
            country: { type: "string", description: "ISO region, e.g. BR." },
            tags: { type: "array", items: { type: "string" } },
          },
          additionalProperties: false,
        },
      },
    },
    required: ["contacts"],
    args: ImportContactsDTOSchema,
    run: async ({ contacts }, { access }) =>
      plain(
        await container.resolve(ImportContactsUseCase).execute({
          accountId: access.accountId,
          rows: contacts,
          source: "MCP",
        }),
      ),
  }),

  contactsTool({
    name: "contacts_list",
    title: "List contacts",
    description:
      "Lists the account's contacts, newest first, with their tags and the total that match. Search finds part of a name, an email or a phone. Pass nextCursor back as cursor for the next page.",
    readOnly: true,
    properties: {
      search: { type: "string" },
      tagIds: {
        type: "array",
        items: { type: "string" },
        description: "Tag ids, from tags_list.",
      },
      tagMatch: {
        type: "string",
        enum: [...TAG_MATCHES],
        description: "any (default): one of the tags; all: every one.",
      },
      email: { type: "string", enum: [...CONTACT_EMAIL_FILTERS] },
      cursor: { type: "string" },
      limit: { type: "integer", minimum: 1, maximum: 100 },
    },
    args: ListContactsDTOSchema,
    run: async (args, { access }) =>
      untrusted(
        await container
          .resolve(ListContactsUseCase)
          .execute({ ...args, accountId: access.accountId }),
      ),
  }),

  contactsTool({
    name: "contacts_tag",
    title: "Tag contacts",
    description:
      "Adds a tag to some contacts, or removes it. Returns how many contacts of the account it reached; other ids are ignored.",
    readOnly: false,
    properties: {
      contactIds: {
        type: "array",
        minItems: 1,
        maxItems: MAX_CONTACTS_PER_BATCH,
        items: { type: "string" },
      },
      action: { type: "string", enum: ["addTag", "removeTag"] },
      tagId: { type: "string", description: "From tags_list." },
    },
    required: ["contactIds", "action", "tagId"],
    args: TagContactsDTOSchema,
    run: async (args, { access }) =>
      plain(
        await container
          .resolve(BulkContactsUseCase)
          .execute({ ...args, accountId: access.accountId }),
      ),
  }),

  contactsTool({
    name: "tags_list",
    title: "List tags",
    description: "Lists the account's tags, with how many contacts each has.",
    readOnly: true,
    properties: {},
    args: NoArgsSchema,
    run: async (_args, { access }) =>
      untrusted(
        await container.resolve(ListTagsUseCase).execute(access.accountId),
      ),
  }),
];
