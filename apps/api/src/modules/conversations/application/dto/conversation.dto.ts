import { z } from "zod";
import { DEVICE_TYPES, INBOX_TABS } from "@pingo/shared-types";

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

/** As many devices as an account can have, and then some. */
const MAX_FILTERED_DEVICES = 50;

const cursorField = z.string().max(100);
/** An ISO 8601 instant, with its offset (the browser's day starts at its own
 *  midnight). */
const instantField = z
  .string()
  .datetime({ offset: true })
  .transform((value) => new Date(value));
const devicesField = z
  .array(z.string().uuid())
  .min(1)
  .max(MAX_FILTERED_DEVICES)
  .optional();

/** The dashboard's inbox: every device of the account, or the ones asked for. */
export const ListChatPreviewsDTOSchema = z
  .object({
    tab: z.enum(INBOX_TABS).default("all"),
    deviceIds: devicesField,
    types: z
      .array(z.enum(DEVICE_TYPES))
      .min(1)
      .max(DEVICE_TYPES.length)
      .optional(),
    search: z.string().trim().min(1).max(100).optional(),
    /** Only chats whose last message is in this range (inclusive). */
    from: instantField.optional(),
    to: instantField.optional(),
    /** Only these chats, and only if they still match the rest: how the
     *  dashboard reads again the chats that a live event names. */
    chatIds: z.array(z.string().uuid()).min(1).max(MAX_PAGE_SIZE).optional(),
    /** `nextCursor` of the previous page. */
    cursor: cursorField.optional(),
    limit: limitField,
  })
  .strict()
  .refine(({ from, to }) => !from || !to || from <= to, {
    message: "`from` must not be after `to`",
    path: ["from"],
  });

const pageFields = {
  /** `nextBefore` of a page: the older messages. */
  before: cursorField.optional(),
  /** `nextAfter` of a page: the newer messages. */
  after: cursorField.optional(),
  /** A message: the page around it, with it. Only one of the three. */
  around: z.string().uuid().optional(),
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

/** The dashboard's search in the words of the messages. */
export const SearchInboxMessagesDTOSchema = z
  .object({
    query: z.string().trim().min(2).max(100),
    deviceIds: devicesField,
    chatId: z.string().uuid().optional(),
    cursor: cursorField.optional(),
    limit: limitField,
  })
  .strict();

export const MarkChatReadDTOSchema = z
  .object({ chatJid: chatJidField })
  .strict();

export const ReactChatMessageDTOSchema = z
  .object({
    /** `""` takes the reaction back. */
    emoji: z.string().max(16),
  })
  .strict();

/** "me" only in Pingo; "everyone", where the channel can. */
export const DeleteChatMessageQuerySchema = z
  .object({ for: z.enum(["me", "everyone"]).default("me") })
  .strict();

/** E.164 digits: a non-zero first digit, 8–15 in all. */
const E164_DIGITS = /^[1-9]\d{7,14}$/;

/** "Nova conversa": a number on a device. The punctuation a person types
 *  (`+55 (11) 98888-7777`) is dropped before it is checked. */
export const StartChatDTOSchema = z
  .object({
    deviceId: z.string().uuid(),
    phone: z
      .string()
      .max(32)
      .transform((value) => value.replace(/\D/g, ""))
      .pipe(
        z
          .string()
          .regex(E164_DIGITS, "phone must be a number with its country code"),
      ),
  })
  .strict();

export type ListChatsDTO = z.infer<typeof ListChatsDTOSchema>;
export type ListChatPreviewsDTO = z.infer<typeof ListChatPreviewsDTOSchema>;
export type ListMessagesDTO =
  | z.infer<typeof ListMessagesDTOSchema>
  | z.infer<typeof ListChatMessagesDTOSchema>;
export type SearchMessagesDTO = z.infer<typeof SearchMessagesDTOSchema>;
export type SearchInboxMessagesDTO = z.infer<
  typeof SearchInboxMessagesDTOSchema
>;
/** The same, in an official device. */
export type SearchOfficialMessagesDTO = Omit<SearchMessagesDTO, "chatJid"> & {
  chatId?: string | undefined;
};
export type StartChatDTO = z.infer<typeof StartChatDTOSchema>;
