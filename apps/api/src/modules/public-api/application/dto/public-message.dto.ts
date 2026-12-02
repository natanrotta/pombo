import { z } from "zod";
import { MAX_REPLY_BUTTONS } from "@pingo/shared-types";
import {
  chatJidField,
  DeleteChatMessageQuerySchema,
  ReactChatMessageDTOSchema,
  ListChatMessagesDTOSchema,
  ListMessagesDTOSchema,
  SearchMessagesDTOSchema,
} from "@modules/conversations/application/dto/conversation.dto";
import {
  buttonsShapeOf,
  linkButtonShape,
  listShape,
  sharedContactsField,
  sharedLocationField,
} from "@modules/conversations/application/dto/channel-content.dto";
import { textField } from "@modules/messaging/application/dto/message.dto";

// E.164: an optional leading +, a non-zero first digit, 8–15 digits total.
const E164 = /^\+?[1-9]\d{7,14}$/;

const phone = z
  .string()
  .trim()
  .regex(E164, "phone must be in E.164 format (e.g. 5548999999999)");

const chatId = z.string().uuid();

/** A chat of the device, by Pingo's id or, on WhatsApp, by its jid. */
const chatTarget = z.union([
  z.object({ chatId }).strict(),
  z.object({ chatJid: chatJidField }).strict(),
]);

/** Who a send goes to: a chat, or a phone (a new conversation). */
export const RecipientSchema = z.union([
  z.object({ chatId }).strict(),
  z.object({ chatJid: chatJidField }).strict(),
  z.object({ phone }).strict(),
]);

/** A file of `POST /media` (no permission needed), or a URL the channel
 *  fetches (the token needs `allowMediaUrls`). */
const media = z.union([
  z.object({ id: z.string().uuid() }).strict(),
  z
    .object({
      url: z
        .string()
        .url()
        .max(2048)
        .regex(/^https?:\/\//i),
    })
    .strict(),
]);

const caption = textField.optional();

/** Half of an emoji is not valid text, and cannot go in a URL. */
const variable = z
  .string()
  .max(1024)
  .refine((value) => !/\p{Surrogate}/u.test(value));

/** One send for every channel; what a channel cannot send is refused with
 *  `CHANNEL_NOT_SUPPORTED` (`GET /devices` lists what each one can). */
export const PublicMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: textField }).strict(),
  z.object({ type: z.literal("image"), media, caption }).strict(),
  z.object({ type: z.literal("audio"), media }).strict(),
  z.object({ type: z.literal("video"), media, caption }).strict(),
  z.object({ type: z.literal("sticker"), media }).strict(),
  z.object({ type: z.literal("gif"), media, caption }).strict(),
  z
    .object({ type: z.literal("location"), location: sharedLocationField })
    .strict(),
  z
    .object({ type: z.literal("contacts"), contacts: sharedContactsField })
    .strict(),
  // As many as the channel that takes the most; each one checks its own.
  z
    .object({
      type: z.literal("buttons"),
      ...buttonsShapeOf(MAX_REPLY_BUTTONS),
    })
    .strict(),
  z.object({ type: z.literal("list"), ...listShape }).strict(),
  z.object({ type: z.literal("cta_url"), ...linkButtonShape }).strict(),
  /** Instagram's big ❤. */
  z.object({ type: z.literal("heart") }).strict(),
  z
    .object({
      type: z.literal("document"),
      media,
      fileName: z.string().trim().min(1).max(240).optional(),
      caption,
    })
    .strict(),
  z
    .object({
      type: z.literal("template"),
      templateId: z.string().uuid(),
      variables: z.record(z.string().max(100), variable).default({}),
      headerMedia: media.optional(),
    })
    .strict(),
]);

export const SendPublicMessageDTOSchema = z
  .object({
    to: RecipientSchema,
    message: PublicMessageSchema,
    /** A message of the same chat, to quote. */
    replyToMessageId: z.string().uuid().optional(),
    /** The newest message the caller read: nothing is sent when the chat has
     *  a newer one (`CHAT_CHANGED`). */
    lastMessageId: z.string().uuid().optional(),
  })
  .strict();

export const ReactPublicDTOSchema = ReactChatMessageDTOSchema;

export const DeleteMessageQuerySchema = DeleteChatMessageQuerySchema;

export const MarkChatReadPublicDTOSchema = chatTarget;

export const ListChatMessagesPublicDTOSchema = z.union([
  ListMessagesDTOSchema,
  ListChatMessagesDTOSchema,
]);

export const SearchMessagesPublicDTOSchema = SearchMessagesDTOSchema.extend({
  chatId: chatId.optional(),
}).refine((body) => !(body.chatId && body.chatJid), {
  message: "Give chatId or chatJid, not both",
});

export const PublicDeviceIdParamSchema = z.object({
  deviceId: z.string().uuid(),
});

export const PublicMessageParamSchema = PublicDeviceIdParamSchema.extend({
  messageId: z.string().uuid(),
});

export const PublicInteractionParamSchema = PublicDeviceIdParamSchema.extend({
  interactionId: z.string().uuid(),
});

export type SendPublicMessageDTO = z.infer<typeof SendPublicMessageDTOSchema>;
