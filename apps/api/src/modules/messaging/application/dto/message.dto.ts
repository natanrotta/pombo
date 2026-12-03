import { z } from "zod";
import { MAX_REPLY_BUTTONS } from "@pingo/shared-types";
import { chatJidField } from "@modules/conversations/application/dto/conversation.dto";
import {
  buttonsShapeOf,
  linkButtonShape,
  listShape,
  sharedContactsField,
  sharedLocationField,
} from "@modules/conversations/application/dto/channel-content.dto";

/** WhatsApp accepts much more, but an agent writing a page is a mistake. */
export const MAX_TEXT_LENGTH = 4096;

export const textField = z.string().trim().min(1).max(MAX_TEXT_LENGTH);

export const SendChatMessageDTOSchema = z.object({
  chatJid: chatJidField,
  text: textField,
  quotedMessageId: z.string().uuid().optional(),
});

// E.164: an optional leading +, a non-zero first digit, 8–15 digits total.
const E164 = /^\+?[1-9]\d{7,14}$/;

const phone = z
  .string()
  .trim()
  .regex(E164, "phone must be in E.164 format (e.g. 5548999999999)");

/** Who a send goes to: a chat, or a phone (a new conversation). A group is a
 *  chat, by its jid. */
export const ChannelRecipientSchema = z.union([
  z.object({ chatId: z.string().uuid() }).strict(),
  z.object({ chatJid: chatJidField }).strict(),
  z.object({ phone }).strict(),
]);

/** A file of `POST /media`, or a URL the channel fetches. */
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
 *  `CHANNEL_NOT_SUPPORTED` (`CHANNEL_CAPABILITIES` says what each one can).
 *  The dashboard and the public API both send it. */
export const ChannelMessageSchema = z.discriminatedUnion("type", [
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

/** `POST /devices/:id/messages`: a send of the dashboard, of any channel. */
export const SendDeviceMessageDTOSchema = z
  .object({
    to: ChannelRecipientSchema,
    message: ChannelMessageSchema,
    /** A message of the same chat, to quote, where the channel quotes. */
    replyToMessageId: z.string().uuid().optional(),
  })
  .strict();

export type SendDeviceMessageDTO = z.infer<typeof SendDeviceMessageDTOSchema>;
