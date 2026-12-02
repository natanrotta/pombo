/**
 * Vocabulary of Instagram: the sends of its chats, and the comments and
 * mentions. The wire contract is declared once in `@pingo/shared-types`. Every
 * text and name here was written by somebody else: render it as text only.
 */
import type {
  InstagramInteractionDTO,
  InstagramInteractionsPageDTO,
  InstagramMediaUploadDTO,
  ListInstagramInteractionsRequestDTO,
  ReplyInstagramInteractionRequestDTO,
  SendInstagramMessageRequestDTO,
  SendInstagramMessageResponseDTO,
} from "@pingo/shared-types";

export type {
  InstagramContext,
  InstagramInteractionKind,
  InstagramMessageContent,
} from "@pingo/shared-types";

export type SendInstagramInput = SendInstagramMessageRequestDTO;
/** `202`: accepted, and already in the chat with this id. */
export type SendInstagramResult = SendInstagramMessageResponseDTO;
/** A file that Pingo keeps for a day, to be sent. */
export type InstagramMedia = InstagramMediaUploadDTO;
/** A comment or a mention. It is public. */
export type InstagramInteraction = InstagramInteractionDTO;
export type InstagramInteractionsPage = InstagramInteractionsPageDTO;
export type ListInteractionsInput = ListInstagramInteractionsRequestDTO;
export type ReplyKind = ReplyInstagramInteractionRequestDTO["kind"];
export type ReplyInteractionInput = ReplyInstagramInteractionRequestDTO;

export interface UploadOptions {
  /** From 0 to 1. */
  onProgress: (progress: number) => void;
  signal: AbortSignal;
}
