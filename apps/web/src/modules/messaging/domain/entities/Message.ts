/**
 * Messaging vocabulary for the web module. The wire contract is declared once
 * in `@pingo/shared-types`; these aliases only give it the module's names.
 */
import type {
  DeviceType,
  MessageStatus,
  MessageStatusResponseDTO,
  QueueSummaryResponseDTO,
  MessageType,
  SendAudioMessageRequestDTO,
  SendChatMessageRequestDTO,
  SendDocumentMessageRequestDTO,
  SendGroupMessageRequestDTO,
  SendImageMessageRequestDTO,
  SendMessageResponseDTO,
  SendTextMessageRequestDTO,
  SendVideoMessageRequestDTO,
} from "@pingo/shared-types";

export type { MessageStatus, MessageType } from "@pingo/shared-types";

/** The compose options the Sandbox offers. `"group"` is a UI-only routing
 *  concept: a group send is a text message to a `@g.us` JID, stored on the
 *  backend as a `text` outbox row — it is NOT a backend message type. A
 *  reaction needs a message to react to, so it is not offered. Each type of
 *  device offers some of them (`DEVICE_CAPABILITIES`). */
/** What the sandbox sends: a fixed list, not every kind of the outbox. */
export type SandboxMessageType =
  | Extract<MessageType, "text" | "image" | "audio" | "video" | "document">
  | "group"
  | "template";

export type SendTextInput = SendTextMessageRequestDTO;
/** A message to a conversation of the inbox. */
export type SendChatInput = SendChatMessageRequestDTO;
export type SendGroupInput = SendGroupMessageRequestDTO;
export type SendImageInput = SendImageMessageRequestDTO;
export type SendAudioInput = SendAudioMessageRequestDTO;
export type SendVideoInput = SendVideoMessageRequestDTO;
export type SendDocumentInput = SendDocumentMessageRequestDTO;
/** `202` means accepted, NOT delivered. */
export type SendMessageResult = SendMessageResponseDTO;
/** A send of any type of device, in the queue of the sandbox. */
export interface SandboxSend {
  messageId: string;
  status: MessageStatus;
  deviceType: DeviceType;
}
/** `GET /messages/:id` — the authoritative, pollable status. */
export type MessageStatusResult = MessageStatusResponseDTO;
/** `GET /messages/queue` — how many sends are still waiting. */
export type QueueSummary = QueueSummaryResponseDTO;
