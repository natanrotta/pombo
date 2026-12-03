import { z } from "zod";
import {
  chatJidField,
  DeleteChatMessageQuerySchema,
  ReactChatMessageDTOSchema,
  ListChatMessagesDTOSchema,
  ListMessagesDTOSchema,
  SearchMessagesDTOSchema,
} from "@modules/conversations/application/dto/conversation.dto";
import {
  ChannelMessageSchema,
  ChannelRecipientSchema,
} from "@modules/messaging/application/dto/message.dto";

const chatId = z.string().uuid();

/** A chat of the device, by Pingo's id or, on WhatsApp, by its jid. */
const chatTarget = z.union([
  z.object({ chatId }).strict(),
  z.object({ chatJid: chatJidField }).strict(),
]);

export const SendPublicMessageDTOSchema = z
  .object({
    to: ChannelRecipientSchema,
    message: ChannelMessageSchema,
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
