import type { SharedContact, SharedLocation } from "@pingo/shared-types";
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
      /** Set when `media` is our own link to an upload (`POST /media`). */
      uploadId?: string | undefined;
      caption?: string | undefined;
      fileName?: string | undefined;
    } & Quotable)
  | ({ type: "location"; location: SharedLocation } & Quotable)
  | ({ type: "contacts"; contacts: SharedContact[] } & Quotable)
  | { type: "reaction"; emoji: string; targetMessageId: string }
  /** "Delete for everyone" of one of our messages. */
  | { type: "revoke"; targetMessageId: string };

/**
 * The JSON in the outbox row. The connector reads it
 * (`outbox.Outgoing` in Go): renaming a field means changing both.
 */
export interface OutgoingContent {
  text?: string | undefined;
  media?: string | undefined;
  fileName?: string | undefined;
  quotedMessageId?: string | undefined;
  emoji?: string | undefined;
  targetMessageId?: string | undefined;
  location?: SharedLocation | undefined;
  contacts?: SharedContact[] | undefined;
}

/** The same test the connector uses to decide to download it (`fetch.go`). */
export const isMediaUrl = (message: OutgoingMessage): boolean =>
  "media" in message && /^https?:\/\//i.test(message.media);

/** A URL that a client chose, not our link to one of its uploads. */
export const isClientMediaUrl = (message: OutgoingMessage): boolean =>
  isMediaUrl(message) && !("uploadId" in message && message.uploadId);

/** The upload the message sends; null when it sends none. */
export const uploadIdOf = (message: OutgoingMessage): string | null =>
  ("uploadId" in message && message.uploadId) || null;

export const toContent = (message: OutgoingMessage): OutgoingContent => {
  switch (message.type) {
    case "text":
      return { text: message.text, quotedMessageId: message.quotedMessageId };
    case "reaction":
      return { emoji: message.emoji, targetMessageId: message.targetMessageId };
    case "revoke":
      return { targetMessageId: message.targetMessageId };
    case "location":
      return {
        location: message.location,
        quotedMessageId: message.quotedMessageId,
      };
    case "contacts":
      return {
        contacts: message.contacts,
        quotedMessageId: message.quotedMessageId,
      };
    default:
      return {
        media: message.media,
        text: message.caption,
        fileName: message.fileName,
        quotedMessageId: message.quotedMessageId,
      };
  }
};
