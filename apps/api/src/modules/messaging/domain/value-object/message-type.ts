/** The content kind of an outbox message. Mirrors the Prisma
 *  `outbox_message_type` enum (`message-type.spec.ts` pins the two). */
export type { MessageType } from "@pingo/shared-types";
export { MESSAGE_TYPES } from "@pingo/shared-types";

/** The kinds that carry a file. */
export type MediaMessageType =
  "image" | "audio" | "video" | "document" | "sticker" | "gif";
