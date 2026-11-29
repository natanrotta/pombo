import type {
  SendTextInput,
  SendImageInput,
  SendAudioInput,
  SendVideoInput,
  SendDocumentInput,
  SendGroupInput,
  SendChatInput,
  ReviewAction,
  ReviewMessage,
  SendMessageResult,
  MessageStatusResult,
  QueueSummary,
} from "@/modules/messaging/domain/entities/Message";

export interface MessagingRepository {
  sendText(deviceId: string, input: SendTextInput): Promise<SendMessageResult>;
  /** A repeated key returns the first message instead of sending another. */
  sendToChat(
    deviceId: string,
    input: SendChatInput,
    idempotencyKey: string,
  ): Promise<SendMessageResult>;
  sendGroupText(
    deviceId: string,
    input: SendGroupInput,
  ): Promise<SendMessageResult>;
  sendImage(
    deviceId: string,
    input: SendImageInput,
  ): Promise<SendMessageResult>;
  sendAudio(
    deviceId: string,
    input: SendAudioInput,
  ): Promise<SendMessageResult>;
  sendVideo(
    deviceId: string,
    input: SendVideoInput,
  ): Promise<SendMessageResult>;
  sendDocument(
    deviceId: string,
    input: SendDocumentInput,
  ): Promise<SendMessageResult>;
  getStatus(
    messageId: string,
    signal?: AbortSignal,
  ): Promise<MessageStatusResult>;
  getQueueSummary(signal?: AbortSignal): Promise<QueueSummary>;
  listForReview(signal?: AbortSignal): Promise<ReviewMessage[]>;
  review(messageId: string, action: ReviewAction): Promise<MessageStatusResult>;
}
