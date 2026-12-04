import type {
  SendDeviceMessageInput,
  SentMessage,
  SentMessageAck,
  UploadOptions,
  UploadedMedia,
} from "@/modules/messaging/domain/entities/Message";

export interface MessagingRepository {
  /** A send of any channel. A repeated key returns the first one. */
  send(
    deviceId: string,
    input: SendDeviceMessageInput,
    idempotencyKey: string,
  ): Promise<SentMessageAck>;
  /** Sends a message that failed again, as a new message of the same chat
   *  (the old one stays as it is). The key is of this new send. */
  resend(
    deviceId: string,
    messageId: string,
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
}
