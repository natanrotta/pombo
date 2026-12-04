/** The content kind of a send of the QR code, as the connector reads it in
 *  `message.outgoing`. */
export type { MessageType } from "@pingo/shared-types";
export { MESSAGE_TYPES } from "@pingo/shared-types";

/** The kinds that carry a file. */
export type MediaMessageType =
  "image" | "audio" | "video" | "document" | "sticker" | "gif";
