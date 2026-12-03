import type {
  MessageStatusResult,
  SendChatInput,
  SendDeviceMessageInput,
  SendMessageResult,
  SentMessage,
  SentMessageAck,
  UploadOptions,
  UploadedMedia,
} from "@/modules/messaging/domain/entities/Message";

export interface MessagingRepository {
  /** A repeated key returns the first message instead of sending another. */
  sendToChat(
    deviceId: string,
    input: SendChatInput,
    idempotencyKey: string,
  ): Promise<SendMessageResult>;
  /** A send of any channel. A repeated key returns the first one. */
  send(
    deviceId: string,
    input: SendDeviceMessageInput,
    idempotencyKey: string,
  ): Promise<SentMessageAck>;
  /** Where a send of `send` (or of an official template) is. */
  getSent(
    deviceId: string,
    messageId: string,
    signal?: AbortSignal,
  ): Promise<SentMessage>;
  /** One file, for a send of any channel. */
  uploadMedia(
    file: File,
    mimeType: string,
    options: UploadOptions,
  ): Promise<UploadedMedia>;
  getStatus(
    messageId: string,
    signal?: AbortSignal,
  ): Promise<MessageStatusResult>;
}
