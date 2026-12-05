import { z } from "zod";
import {
  INSTAGRAM_COMMENT_MAX,
  INSTAGRAM_INTERACTION_KINDS,
  INSTAGRAM_INTERACTIVE_LIMITS as LIMITS,
  INSTAGRAM_TEXT_MAX_BYTES,
} from "@pingo/shared-types";
import { replyButtonsField } from "@modules/conversations/application/dto/channel-content.dto";

/** Meta's ids are numbers, too long for a number. */
const metaId = z
  .string()
  .trim()
  .regex(/^\d{5,25}$/);

/** The code of the login with Facebook (a configuration of system-user
 *  token): it can be long, never with a space. */
const loginCode = z.string().trim().min(20).max(2000).regex(/^\S+$/);

export const ListSignupInstagramAccountsDTOSchema = z
  .object({ code: loginCode })
  .strict();

export type ListSignupInstagramAccountsDTO = z.infer<
  typeof ListSignupInstagramAccountsDTOSchema
>;

export const InstagramSignupDTOSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    instagramId: metaId,
    /** The id that `POST /signup/accounts` gave to the login it kept. */
    signupId: z.string().uuid(),
  })
  .strict();

/** What a new login with Facebook gave: the only way to replace a token. */
export const UpdateInstagramCredentialsDTOSchema = z
  .object({ code: loginCode })
  .strict();

/** Meta counts bytes. Half of an emoji is not valid text either. */
const messageText = z
  .string()
  .trim()
  .min(1)
  .refine(
    (value) => Buffer.byteLength(value, "utf8") <= INSTAGRAM_TEXT_MAX_BYTES,
    `At most ${INSTAGRAM_TEXT_MAX_BYTES} bytes`,
  )
  .refine((value) => !/\p{Surrogate}/u.test(value));

/** Meta fetches it, and only over https. */
const httpsUrl = z
  .string()
  .url()
  .max(2048)
  .regex(/^https:\/\//i);

/** A file: only from a URL (an upload of `POST /media` is one). */
const fileUrl = z.object({ url: httpsUrl }).strict();

const label = (max: number) => z.string().trim().min(1).max(max);

export const SendInstagramMessageDTOSchema = z
  .object({
    chatId: z.string().uuid(),
    message: z.discriminatedUnion("type", [
      z.object({ type: z.literal("text"), text: messageText }).strict(),
      z.object({ type: z.literal("image"), media: fileUrl }).strict(),
      // Sent as an image: Instagram plays it.
      z.object({ type: z.literal("gif"), media: fileUrl }).strict(),
      z.object({ type: z.literal("video"), media: fileUrl }).strict(),
      z.object({ type: z.literal("audio"), media: fileUrl }).strict(),
      // A PDF. The name is only kept for the chat: Meta shows its own.
      z
        .object({
          type: z.literal("document"),
          media: fileUrl,
          fileName: label(240).optional(),
        })
        .strict(),
      z.object({ type: z.literal("heart") }).strict(),
      // Quick replies: the person taps one, and its title comes back as a
      // message whose reply has its id.
      z
        .object({
          type: z.literal("buttons"),
          text: messageText,
          buttons: replyButtonsField(LIMITS.quickRepliesMax),
        })
        .strict(),
      // A button template with one link.
      z
        .object({
          type: z.literal("cta_url"),
          text: label(LIMITS.buttonTemplateTextMax),
          buttonText: label(LIMITS.buttonTemplateTitleMax),
          url: httpsUrl,
        })
        .strict(),
      // Only ❤, which the use case checks, so its refusal says why.
      z
        .object({
          type: z.literal("reaction"),
          messageId: z.string().uuid(),
          emoji: z.string().max(16),
        })
        .strict(),
    ]),
    replyToMessageId: z.string().uuid().optional(),
  })
  .strict();

export const MarkInstagramChatReadDTOSchema = z
  .object({ chatId: z.string().uuid() })
  .strict();

export const ListInstagramInteractionsDTOSchema = z
  .object({
    deviceId: z.string().uuid().optional(),
    kind: z.enum(INSTAGRAM_INTERACTION_KINDS).optional(),
    before: z.string().max(100).optional(),
    limit: z.number().int().min(1).max(100).default(50),
  })
  .strict();

export const ReplyInstagramInteractionDTOSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("PUBLIC"),
      text: z.string().trim().min(1).max(INSTAGRAM_COMMENT_MAX),
    })
    .strict(),
  z.object({ kind: z.literal("PRIVATE"), text: messageText }).strict(),
]);

export const InstagramInteractionsByIdsDTOSchema = z
  .object({ ids: z.array(z.string().uuid()).min(1).max(100) })
  .strict();

export const InstagramPostParamSchema = z.object({
  id: z.string().uuid(),
  mediaId: z.string().regex(/^\d{1,30}$/),
});

export const InstagramInteractionParamSchema = z.object({
  id: z.string().uuid(),
  interactionId: z.string().uuid(),
});

/** What `RegisterInstagramDeviceUseCase` takes: the login's token, already
 *  exchanged. No request carries it. */
export interface RegisterInstagramDeviceDTO {
  name: string;
  instagramId: string;
  token: string;
}
export type InstagramSignupDTO = z.infer<typeof InstagramSignupDTOSchema>;
export type UpdateInstagramCredentialsDTO = z.infer<
  typeof UpdateInstagramCredentialsDTOSchema
>;
export type SendInstagramMessageDTO = z.infer<
  typeof SendInstagramMessageDTOSchema
>;
export type ListInstagramInteractionsDTO = z.infer<
  typeof ListInstagramInteractionsDTOSchema
>;
export type ReplyInstagramInteractionDTO = z.infer<
  typeof ReplyInstagramInteractionDTOSchema
>;
