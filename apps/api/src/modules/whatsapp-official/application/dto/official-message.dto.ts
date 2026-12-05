import { z } from "zod";
import {
  buttonsShape,
  linkButtonShape,
  listShape,
  sharedContactsField,
  sharedLocationField,
} from "@modules/conversations/application/dto/channel-content.dto";
import { OFFICIAL_MEDIA_REF } from "@modules/whatsapp-official/domain/value-object/official-outgoing";
import {
  OFFICIAL_CAPTION_MAX,
  OFFICIAL_TEXT_MAX,
  type OfficialMediaSource,
  type OfficialRecipient,
} from "@pingo/shared-types";

const phone = z
  .string()
  .max(40)
  .transform((value) => value.replace(/\D/g, ""))
  .pipe(z.string().min(8).max(15));

const recipient = z.union([
  z.object({ chatId: z.string().uuid() }).strict(),
  z.object({ phone }).strict(),
]) as z.ZodType<OfficialRecipient, z.ZodTypeDef, OfficialRecipient>;

const media = z.union([
  // As `POST …/media` answered it: Meta's id, signed for the device.
  z.object({ mediaId: z.string().regex(OFFICIAL_MEDIA_REF) }).strict(),
  // Meta fetches it, and only over https.
  z
    .object({
      url: z
        .string()
        .url()
        .max(2048)
        .regex(/^https:\/\//i),
    })
    .strict(),
]) as z.ZodType<OfficialMediaSource, z.ZodTypeDef, OfficialMediaSource>;

const caption = z.string().trim().min(1).max(OFFICIAL_CAPTION_MAX).optional();

/** Half of an emoji is not valid text, and cannot go in a URL. */
const variable = z
  .string()
  .max(1024)
  .refine((value) => !/\p{Surrogate}/u.test(value));

const message = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("text"),
      text: z.string().trim().min(1).max(OFFICIAL_TEXT_MAX),
    })
    .strict(),
  z.object({ type: z.literal("image"), media, caption }).strict(),
  z.object({ type: z.literal("audio"), media }).strict(),
  z.object({ type: z.literal("video"), media, caption }).strict(),
  z.object({ type: z.literal("sticker"), media }).strict(),
  z
    .object({ type: z.literal("location"), location: sharedLocationField })
    .strict(),
  z
    .object({ type: z.literal("contacts"), contacts: sharedContactsField })
    .strict(),
  z.object({ type: z.literal("buttons"), ...buttonsShape }).strict(),
  z.object({ type: z.literal("list"), ...listShape }).strict(),
  z.object({ type: z.literal("cta_url"), ...linkButtonShape }).strict(),
  z
    .object({
      type: z.literal("reaction"),
      /** A message the person sent, in the same chat. */
      messageId: z.string().uuid(),
      /** `""` takes the reaction back. */
      emoji: z.string().max(16),
    })
    .strict(),
  z
    .object({
      type: z.literal("document"),
      media,
      fileName: z.string().trim().min(1).max(240),
      caption,
    })
    .strict(),
  z
    .object({
      type: z.literal("template"),
      templateId: z.string().uuid(),
      variables: z.record(z.string().max(100), variable),
      headerMedia: media.optional(),
    })
    .strict(),
]);

export const SendOfficialMessageDTOSchema = z
  .object({
    to: recipient,
    message,
    replyToMessageId: z.string().uuid().optional(),
  })
  .strict();

export const MarkOfficialChatReadDTOSchema = z
  .object({ chatId: z.string().uuid() })
  .strict();

export type SendOfficialMessageDTO = z.infer<
  typeof SendOfficialMessageDTOSchema
>;
