import type {
  SharedContact,
  SharedLocation,
  StoredContent,
  StoredMessageType,
} from "@pingo/shared-types";
import type { SentFile } from "@modules/conversations/domain/provider/channel.interface";
import type { MediaMessageType, MessageType } from "./message-type";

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
      /** The copy of that upload that the message keeps. */
      file?: SentFile | undefined;
      caption?: string | undefined;
      fileName?: string | undefined;
    } & Quotable)
  | ({ type: "location"; location: SharedLocation } & Quotable)
  | ({ type: "contacts"; contacts: SharedContact[] } & Quotable)
  | { type: "reaction"; emoji: string; targetMessageId: string }
  /** "Delete for everyone" of one of our messages. */
  | { type: "revoke"; targetMessageId: string };

/**
 * What a send asks for. With its `type` (`QueuedOutgoing`) it is the JSON of
 * `message.outgoing`, which the connector reads (`outbox.Outgoing` in Go):
 * renaming a field means changing both.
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

/** The message's own copy of the upload it sends; null when it sends none. */
export const sentFileOfOutgoing = (message: OutgoingMessage): SentFile | null =>
  ("file" in message && message.file) || null;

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

/** `message.outgoing` of a send of the QR code. */
export type QueuedOutgoing = { type: MessageType } & OutgoingContent;

/** The type of the row that only carries a delete for everyone. */
export type CarrierType = "reaction" | "revoke";

/**
 * How the chat shows a send until WhatsApp takes it: the connector then
 * writes the content as it really went (the file's size and type, the
 * quoted message). A reaction and a delete for everyone are no message: their
 * row only carries the send (`core/database/reaction-carrier`).
 */
export const toPreview = (
  message: OutgoingMessage,
): { type: StoredMessageType | CarrierType; content: StoredContent } => {
  switch (message.type) {
    case "text":
      return { type: "text", content: { text: message.text } };
    case "reaction":
    case "revoke":
      return { type: message.type, content: {} };
    case "location": {
      const { latitude, longitude, name, address } = message.location;
      return {
        type: "location",
        content: {
          location: {
            latitude,
            longitude,
            ...(name !== undefined && { name }),
            ...(address !== undefined && { address }),
          },
        },
      };
    }
    case "contacts":
      return {
        type: "contact",
        content: {
          contacts: message.contacts.map(({ name, phones }) => ({
            name,
            phones,
          })),
        },
      };
    default:
      return {
        // WhatsApp has no GIF type: it is a video that loops.
        type: message.type === "gif" ? "video" : message.type,
        content: {
          ...(message.caption !== undefined && { text: message.caption }),
          media: {
            ...(message.fileName !== undefined && {
              fileName: message.fileName,
            }),
            ...(message.type === "gif" && { gif: true }),
          },
        },
      };
  }
};
