import { z } from "zod";

/** A person (`@lid`, `@s.whatsapp.net`) or a group (`@g.us`). */
export const chatJidField = z
  .string()
  .trim()
  .max(128)
  .regex(/^[^@\s]+@(lid|s\.whatsapp\.net|g\.us)$/);

/** How an agent names a chat: its jid, or its id in an official device, where it
 *  has no jid. */
export const chatRefField = z.union([z.string().uuid(), chatJidField]);

export const MAX_PAGE_SIZE = 100;

const limitField = z.number().int().min(1).max(MAX_PAGE_SIZE).default(50);

// These reads are POSTs on purpose: a chat id can contain a phone number, and
// a search is what somebody wrote. Neither may end up in a URL, because URLs
// are logged by every proxy on the way.
export const ListChatsDTOSchema = z
  .object({
    search: z.string().trim().min(1).max(100).optional(),
    limit: limitField,
  })
  .strict();

/** The dashboard's list: every device, or only one. */
export const ListChatPreviewsDTOSchema = ListChatsDTOSchema.extend({
  deviceId: z.string().uuid().optional(),
}).strict();

const pageFields = {
  /** `nextBefore` of the previous page. */
  before: z.string().max(100).optional(),
  limit: limitField,
};

/** The token surfaces of the unofficial devices. */
export const ListMessagesDTOSchema = z
  .object({ chatJid: chatJidField, ...pageFields })
  .strict();

/** The dashboard and the official devices: any type of chat. */
export const ListChatMessagesDTOSchema = z
  .object({ chatId: z.string().uuid(), ...pageFields })
  .strict();

export const SearchMessagesDTOSchema = z
  .object({
    query: z.string().trim().min(2).max(100),
    chatJid: chatJidField.optional(),
    limit: limitField,
  })
  .strict();

export const MarkChatReadDTOSchema = z
  .object({ chatJid: chatJidField })
  .strict();

export type ListChatsDTO = z.infer<typeof ListChatsDTOSchema>;
export type ListChatPreviewsDTO = z.infer<typeof ListChatPreviewsDTOSchema>;
export type ListMessagesDTO =
  | z.infer<typeof ListMessagesDTOSchema>
  | z.infer<typeof ListChatMessagesDTOSchema>;
export type SearchMessagesDTO = z.infer<typeof SearchMessagesDTOSchema>;
/** The same, in an official device. */
export type SearchOfficialMessagesDTO = Omit<SearchMessagesDTO, "chatJid"> & {
  chatId?: string | undefined;
};
