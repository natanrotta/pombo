import { z } from "zod";
import { chatJidField } from "@modules/conversations/application/dto/conversation.dto";

/** Each chat comes with its messages, so a page is small. */
export const MAX_WAITING_CHATS = 20;

export const ListWaitingChatsDTOSchema = z
  .object({
    limit: z.number().int().min(1).max(MAX_WAITING_CHATS).default(10),
  })
  .strict();

export const DismissWaitingChatDTOSchema = z
  .object({
    chatJid: chatJidField,
    /** The newest message the caller read. */
    lastMessageId: z.string().uuid(),
  })
  .strict();

export type ListWaitingChatsDTO = z.infer<typeof ListWaitingChatsDTOSchema>;
export type DismissWaitingChatDTO = z.infer<typeof DismissWaitingChatDTOSchema>;
