import { z } from "zod";
import {
  INSTAGRAM_COMMENT_MAX,
  INSTAGRAM_INTERACTION_KINDS,
  INSTAGRAM_TEXT_MAX_BYTES,
  type InstagramMediaSource,
} from "@pingo/shared-types";

/** Meta's ids are numbers, too long for a number. */
const metaId = z
  .string()
  .trim()
  .regex(/^\d{5,25}$/);

const tokenField = z.string().trim().min(20).max(1000).regex(/^\S+$/);

export const RegisterInstagramDeviceDTOSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    instagramId: metaId,
    token: tokenField,
  })
  .strict();

export const UpdateInstagramCredentialsDTOSchema = z
  .object({ token: tokenField })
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

const media = z.union([
  // `<uuid>.<jpg|png>`, as the upload returns it.
  z
    .object({
      mediaId: z.string().regex(/^[0-9a-f-]{36}\.(jpg|png)$/),
    })
    .strict(),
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
]) as z.ZodType<InstagramMediaSource, z.ZodTypeDef, InstagramMediaSource>;

export const SendInstagramMessageDTOSchema = z
  .object({
    chatId: z.string().uuid(),
    message: z.discriminatedUnion("type", [
      z.object({ type: z.literal("text"), text: messageText }).strict(),
      z.object({ type: z.literal("image"), media }).strict(),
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

export const HideInstagramInteractionDTOSchema = z
  .object({ hidden: z.boolean() })
  .strict();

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

export type RegisterInstagramDeviceDTO = z.infer<
  typeof RegisterInstagramDeviceDTOSchema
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
