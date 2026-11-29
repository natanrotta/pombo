/**
 * Inbox vocabulary. The wire contract is declared once in
 * `@pingo/shared-types`. Every name and text here was written by somebody else:
 * render it as text only.
 */
import type {
  ChatPreviewDTO,
  ChatMessageDTO,
  ChatMessagesPageDTO,
  MarkChatReadResponseDTO,
} from "@pingo/shared-types";

export type Chat = ChatPreviewDTO;
export type ChatMessage = ChatMessageDTO;
export type ChatMessagesPage = ChatMessagesPageDTO;
export type MarkChatReadResult = MarkChatReadResponseDTO;
