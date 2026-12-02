import { z } from "zod";
import { MAX_SHARED_CONTACTS } from "@pingo/shared-types";
import { chatJidField } from "@modules/conversations/application/dto/conversation.dto";
import type { MediaMessageType } from "@modules/messaging/domain/value-object/message-type";
import type { OutgoingMessage } from "@modules/messaging/domain/value-object/outgoing-content";

/** WhatsApp accepts much more, but an agent writing a page is a mistake. */
export const MAX_TEXT_LENGTH = 4096;

export const textField = z.string().trim().min(1).max(MAX_TEXT_LENGTH);
const phone = z.string().trim().min(5).max(32);

/** A place to share. */
export const sharedLocationField = z
  .object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    name: z.string().trim().min(1).max(256).optional(),
    address: z.string().trim().min(1).max(512).optional(),
  })
  .strict();

/** Contact cards to share; a phone is kept as its digits. */
export const sharedContactsField = z
  .array(
    z
      .object({
        name: z.string().trim().min(1).max(256),
        phones: z
          .array(
            z
              .string()
              .regex(/^[\d\s()+.-]+$/)
              .transform((value) => value.replace(/\D/g, ""))
              .pipe(z.string().min(8).max(15)),
          )
          .max(5)
          .default([]),
      })
      .strict(),
  )
  .min(1)
  .max(MAX_SHARED_CONTACTS);
const nonEmpty = z.string().trim().min(1);
const caption = textField.optional();

export const SendMessageDTOSchema = z.object({ phone, text: textField });

export const SendChatMessageDTOSchema = z.object({
  chatJid: chatJidField,
  text: textField,
  quotedMessageId: z.string().uuid().optional(),
});

// Accepts exactly what `GET /devices/:id/groups` returns: the part before `@`
// can be numeric, a legacy `<creator>-<timestamp>`, or a future form.
export const SendGroupMessageDTOSchema = z.object({
  groupJid: z
    .string()
    .trim()
    .max(128)
    .regex(/^[^@\s]+@g\.us$/),
  text: textField,
});

// A URL or base64: the connector tells them apart and downloads URLs only from
// public addresses. The public API reuses these shapes.
export const imageBody = { image: nonEmpty, caption };
export const audioBody = { audio: nonEmpty };
export const videoBody = { video: nonEmpty, caption };
export const documentBody = {
  document: nonEmpty,
  fileName: nonEmpty.max(255).optional(),
  caption,
};

export const SendImageDTOSchema = z.object({ phone, ...imageBody });
export const SendAudioDTOSchema = z.object({ phone, ...audioBody });
export const SendVideoDTOSchema = z.object({ phone, ...videoBody });
export const SendDocumentDTOSchema = z.object({ phone, ...documentBody });

export type MediaBody = Partial<Record<MediaMessageType, string>> & {
  caption?: string;
  fileName?: string;
};

/** Turns a validated media body into the message. The file is in the field
 *  named after its type. */
export const toMediaMessage = (
  type: MediaMessageType,
  body: MediaBody,
): OutgoingMessage => ({
  type,
  media: body[type] ?? "",
  caption: body.caption,
  fileName: body.fileName,
});
