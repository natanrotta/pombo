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

/** Known everywhere by its `id`. The `jid` only goes to unofficial sends. */
export type Chat = ChatPreviewDTO;
/** Enough to know which route acts on it. */
export type ChatRef = Pick<Chat, "id" | "deviceId" | "type" | "jid">;
export type ChatMessage = ChatMessageDTO;
export type ChatMessagesPage = ChatMessagesPageDTO;
export type MarkChatReadResult = MarkChatReadResponseDTO;
