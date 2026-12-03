import { z } from "zod";
import { MAX_REPLY_BUTTONS } from "@pingo/shared-types";
import {
  ListChatsDTOSchema,
  ListMessagesDTOSchema,
  SearchMessagesDTOSchema,
  chatRefField,
} from "@modules/conversations/application/dto/conversation.dto";
import { GetUpdatesQuerySchema } from "@modules/events/application/dto/device-updates.dto";
import {
  buttonsShapeOf,
  linkButtonShape,
  listShape,
  sharedContactsField,
  sharedLocationField,
} from "@modules/conversations/application/dto/channel-content.dto";
import { textField } from "@modules/messaging/application/dto/message.dto";
import { toDigits } from "@modules/messaging/domain/value-object/wa-jid";
import {
  DismissWaitingChatDTOSchema,
  ListWaitingChatsDTOSchema,
} from "@modules/replies/application/dto/waiting-chats.dto";

import {
  ListInstagramInteractionsDTOSchema,
  ReplyInstagramInteractionDTOSchema,
} from "@modules/instagram/application/dto/instagram.dto";

// Optional: a token that reaches a single device does not need to name it.
const deviceId = z.string().uuid().optional();

export const StatusArgsSchema = z.object({ deviceId }).strict();
export const ListChatsArgsSchema = ListChatsDTOSchema.omit({ search: true })
  .extend({ deviceId })
  .strict();
export const FindContactArgsSchema = z
  .object({ deviceId, query: z.string().trim().min(1).max(100) })
  .strict();
export const GetMessagesArgsSchema = ListMessagesDTOSchema.extend({
  chatJid: chatRefField,
  deviceId,
}).strict();
export const SearchMessagesArgsSchema = SearchMessagesDTOSchema.extend({
  chatJid: chatRefField.optional(),
  deviceId,
}).strict();
export const GetUpdatesArgsSchema = GetUpdatesQuerySchema.extend({
  deviceId,
}).strict();
export const WaitingChatsArgsSchema = ListWaitingChatsDTOSchema.extend({
  deviceId,
}).strict();
export const NoReplyNeededArgsSchema = DismissWaitingChatDTOSchema.extend({
  deviceId,
}).strict();
export const DownloadMediaArgsSchema = z
  .object({ deviceId, messageId: z.string().uuid() })
  .strict();
export const MarkReadArgsSchema = z
  .object({ deviceId, chatJid: chatRefField })
  .strict();

export const InstagramInteractionsArgsSchema =
  ListInstagramInteractionsDTOSchema.omit({ deviceId: true })
    .extend({ deviceId })
    .strict();
export const InstagramReplyArgsSchema = z
  .object({
    deviceId,
    interactionId: z.string().uuid(),
    kind: z.enum(["PUBLIC", "PRIVATE"]),
    text: z.string(),
    idempotencyKey: z.string().trim().min(8).max(200),
  })
  .strict()
  // The same limits as the REST API, which depend on the kind.
  .transform((args, ctx) => {
    const reply = ReplyInstagramInteractionDTOSchema.safeParse({
      kind: args.kind,
      text: args.text,
    });
    if (!reply.success) {
      for (const issue of reply.error.issues) ctx.addIssue(issue);
      return z.NEVER;
    }
    return { ...args, ...reply.data };
  });

/** What `whatsapp_send` sends; a template has its own tool. */
export const MCP_SEND_TYPES = [
  "text",
  "image",
  "audio",
  "video",
  "document",
  "sticker",
  "gif",
  "location",
  "contacts",
  "buttons",
  "list",
  "cta_url",
  "reaction",
  "heart",
] as const;

/** What each interactive type is checked against, as the REST API does. Each
 *  channel then checks its own limits (`REPLY_BUTTONS_MAX`). */
const INTERACTIVE_SCHEMAS = {
  buttons: z.object(buttonsShapeOf(MAX_REPLY_BUTTONS)).strict(),
  list: z.object(listShape).strict(),
  cta_url: z.object(linkButtonShape).strict(),
};

/** The fields of an interactive send, by its type. */
const interactiveOf = (args: {
  type: keyof typeof INTERACTIVE_SCHEMAS;
  text?: string | undefined;
  header?: string | undefined;
  footer?: string | undefined;
  buttons?: unknown;
  buttonText?: string | undefined;
  sections?: unknown;
  url?: string | undefined;
}): Record<string, unknown> => {
  const { text, header, footer } = args;
  const frame = { text, header, footer };
  switch (args.type) {
    case "buttons":
      return { ...frame, buttons: args.buttons };
    case "list":
      return { ...frame, buttonText: args.buttonText, sections: args.sections };
    case "cta_url":
      return { ...frame, buttonText: args.buttonText, url: args.url };
  }
};

export const SendArgsSchema = z
  .object({
    deviceId,
    to: z.union([
      chatRefField,
      z
        .string()
        // Never a chat's id, even a mistyped one: its digits would be somebody
        // else's number.
        .regex(/^[\d\s()+.-]+$/)
        .transform(toDigits)
        .pipe(z.string().min(8).max(15)),
    ]),
    type: z.enum(MCP_SEND_TYPES).default("text"),
    text: textField.optional(),
    mediaId: z.string().uuid().optional(),
    mediaUrl: z
      .string()
      .url()
      .regex(/^https?:\/\//i)
      .optional(),
    fileName: z.string().trim().min(1).max(255).optional(),
    replyToMessageId: z.string().uuid().optional(),
    emoji: z.string().max(16).optional(),
    reactToMessageId: z.string().uuid().optional(),
    location: sharedLocationField.optional(),
    contacts: sharedContactsField.optional(),
    // Buttons, a list or a link button: `text` is the body. Each is checked
    // whole below, with the limits of its type.
    header: z.string().optional(),
    footer: z.string().optional(),
    buttons: z.array(z.unknown()).optional(),
    buttonText: z.string().optional(),
    sections: z.array(z.unknown()).optional(),
    url: z.string().optional(),
    lastMessageId: z.string().uuid().optional(),
    idempotencyKey: z.string().trim().min(8).max(200),
  })
  .strict()
  .superRefine((args, ctx) => {
    const require = (field: keyof typeof args): void => {
      if (args[field] === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [field],
          message: `${field} is required when type is "${args.type}"`,
        });
      }
    };
    if (args.type === "text") {
      require("text");
    } else if (args.type === "heart") {
      // Nothing to carry.
    } else if (args.type === "reaction") {
      // An empty emoji removes the reaction, so it must be explicit.
      require("emoji");
      require("reactToMessageId");
    } else if (args.type === "location" || args.type === "contacts") {
      require(args.type);
    } else if (
      args.type === "buttons" ||
      args.type === "list" ||
      args.type === "cta_url"
    ) {
      const checked = INTERACTIVE_SCHEMAS[args.type].safeParse(
        interactiveOf({ ...args, type: args.type }),
      );
      for (const issue of checked.success ? [] : checked.error.issues) {
        ctx.addIssue(issue);
      }
    } else if ((args.mediaId === undefined) === (args.mediaUrl === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["mediaId"],
        message: `exactly one of mediaId and mediaUrl is required when type is "${args.type}"`,
      });
    }
  });

export type SendArgs = z.infer<typeof SendArgsSchema>;

/** The buttons, list or link button of `args`, as their schema reads them.
 *  Only for args that passed `SendArgsSchema` with this type. */
export const interactiveArgs = <Type extends keyof typeof INTERACTIVE_SCHEMAS>(
  type: Type,
  args: SendArgs,
): z.output<(typeof INTERACTIVE_SCHEMAS)[Type]> =>
  INTERACTIVE_SCHEMAS[type].parse(interactiveOf({ ...args, type })) as z.output<
    (typeof INTERACTIVE_SCHEMAS)[Type]
  >;
