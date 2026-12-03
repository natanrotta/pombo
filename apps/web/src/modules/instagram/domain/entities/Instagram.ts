/**
 * Vocabulary of Instagram: the comments and mentions, and the answers to
 * them (its chats send through the unified route of `messaging`). The wire contract is declared once in `@pingo/shared-types`. Every
 * text and name here was written by somebody else: render it as text only.
 */
import type {
  InstagramInteractionDTO,
  ReplyInstagramInteractionRequestDTO,
} from "@pingo/shared-types";

export type {
  InstagramContext,
  InstagramInteractionKind,
  InstagramPostRef,
} from "@pingo/shared-types";

/** A comment or a mention, and what can still be done about it. It is
 *  public, and it is also a message of the chat of who wrote it. */
export type InstagramInteraction = InstagramInteractionDTO;
export type ReplyKind = ReplyInstagramInteractionRequestDTO["kind"];
export type ReplyInteractionInput = ReplyInstagramInteractionRequestDTO;
