/**
 * Messaging vocabulary for the web module. The wire contract is declared once
 * in `@pingo/shared-types`; these aliases only give it the module's names.
 */
import type {
  ChannelSendType,
  MediaUploadDTO,
  MessageStatus,
  MessageStatusResponseDTO,
  SendChatMessageRequestDTO,
  SendDeviceMessageRequestDTO,
  SendMessageResponseDTO,
  SentMessageDTO,
  SentMessageResponseDTO,
} from "@pingo/shared-types";

export type {
  ChannelMessageRequest,
  ChannelRecipient,
  MessageStatus,
  MessageType,
} from "@pingo/shared-types";

/** A message to a conversation of the inbox. */
export type SendChatInput = SendChatMessageRequestDTO;
/** `202` means accepted, NOT delivered. */
export type SendMessageResult = SendMessageResponseDTO;
/** `GET /messages/:id` — the authoritative, pollable status. */
export type MessageStatusResult = MessageStatusResponseDTO;

/** A send of any channel: `POST /devices/:id/messages`. */
export type SendDeviceMessageInput = SendDeviceMessageRequestDTO;
/** Its `202`: queued, NOT delivered. */
export type SentMessageAck = SentMessageResponseDTO;
/** Where a send of any channel is (`GET /devices/:id/messages/:messageId`). */
export type SentMessage = SentMessageDTO;
/** A file of `POST /media`, which any channel's send names by its id. */
export type UploadedMedia = MediaUploadDTO;

/** What the Sandbox sends: what the channel sends (`CHANNEL_CAPABILITIES`),
 *  but a reaction, which needs a message it received. */
export type SandboxSendType = Exclude<ChannelSendType, "reaction">;

/** A status that cannot change any more: following the message stops here. */
export const FINAL_MESSAGE_STATUSES: ReadonlySet<MessageStatus> =
  new Set<MessageStatus>(["READ", "PLAYED", "FAILED"]);

export interface UploadOptions {
  /** From 0 to 1. */
  onProgress: (progress: number) => void;
  signal: AbortSignal;
}
