/**
 * Vocabulary of Instagram: the sends of its chats, and the comments and
 * mentions. The wire contract is declared once in `@pingo/shared-types`. Every
 * text and name here was written by somebody else: render it as text only.
 */
import type {
  InstagramInteractionDTO,
  InstagramMediaUploadDTO,
  ReplyInstagramInteractionRequestDTO,
  SendInstagramMessageRequestDTO,
  SendInstagramMessageResponseDTO,
} from "@pingo/shared-types";

export type {
  InstagramContext,
  InstagramInteractionKind,
  InstagramMessageContent,
  InstagramPostRef,
} from "@pingo/shared-types";

export type SendInstagramInput = SendInstagramMessageRequestDTO;
/** `202`: accepted, and already in the chat with this id. */
export type SendInstagramResult = SendInstagramMessageResponseDTO;
/** A file that Pingo keeps for a day, to be sent. */
export type InstagramMedia = InstagramMediaUploadDTO;
/** A comment or a mention, and what can still be done about it. It is
 *  public, and it is also a message of the chat of who wrote it. */
export type InstagramInteraction = InstagramInteractionDTO;
export type ReplyKind = ReplyInstagramInteractionRequestDTO["kind"];
export type ReplyInteractionInput = ReplyInstagramInteractionRequestDTO;

export interface UploadOptions {
  /** From 0 to 1. */
  onProgress: (progress: number) => void;
  signal: AbortSignal;
}
