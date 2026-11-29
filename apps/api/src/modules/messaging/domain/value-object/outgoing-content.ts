import type { MediaMessageType } from "./message-type";

interface Quotable {
  /** Pingo's id of the message being answered. */
  quotedMessageId?: string | undefined;
}

/** What a send carries, by kind. */
export type OutgoingMessage =
  | ({ type: "text"; text: string } & Quotable)
  | ({
      type: MediaMessageType;
      /** A URL or base64. */
      media: string;
      caption?: string | undefined;
      fileName?: string | undefined;
    } & Quotable)
  | { type: "reaction"; emoji: string; targetMessageId: string };

/**
 * The JSON sealed into the outbox row. The connector reads it
 * (`outbox.Outgoing` in Go): renaming a field means changing both.
 */
export interface OutgoingContent {
  text?: string | undefined;
  media?: string | undefined;
  fileName?: string | undefined;
  quotedMessageId?: string | undefined;
  emoji?: string | undefined;
  targetMessageId?: string | undefined;
}

/** The same test the connector uses to decide to download it (`fetch.go`). */
export const isMediaUrl = (message: OutgoingMessage): boolean =>
  "media" in message && /^https?:\/\//i.test(message.media);

export const toContent = (message: OutgoingMessage): OutgoingContent => {
  switch (message.type) {
    case "text":
      return { text: message.text, quotedMessageId: message.quotedMessageId };
    case "reaction":
      return { emoji: message.emoji, targetMessageId: message.targetMessageId };
    default:
      return {
        media: message.media,
        text: message.caption,
        fileName: message.fileName,
        quotedMessageId: message.quotedMessageId,
      };
  }
};
