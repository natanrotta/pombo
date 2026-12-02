import { z } from "zod";
import {
  ListChatsDTOSchema,
  ListMessagesDTOSchema,
  SearchMessagesDTOSchema,
  chatRefField,
} from "@modules/conversations/application/dto/conversation.dto";
import { GetUpdatesQuerySchema } from "@modules/events/application/dto/device-updates.dto";
import {
  sharedContactsField,
  sharedLocationField,
  textField,
} from "@modules/messaging/application/dto/message.dto";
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
  "reaction",
] as const;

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
    } else if (args.type === "reaction") {
      // An empty emoji removes the reaction, so it must be explicit.
      require("emoji");
      require("reactToMessageId");
    } else if (args.type === "location" || args.type === "contacts") {
      require(args.type);
    } else if ((args.mediaId === undefined) === (args.mediaUrl === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["mediaId"],
        message: `exactly one of mediaId and mediaUrl is required when type is "${args.type}"`,
      });
    }
  });

export type SendArgs = z.infer<typeof SendArgsSchema>;
