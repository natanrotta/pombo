import { httpClient } from "@/core/http/httpClient";
import { newIdempotencyKey } from "@/shared/utils/idempotencyKey";
import type { MessagingRepository } from "@/modules/messaging/domain/repositories/MessagingRepository";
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

// The httpClient response interceptor unwraps `{ ok, data }` → each call
// resolves to the inner `data` directly.
export class HttpMessagingRepository implements MessagingRepository {
  sendText(deviceId: string, input: SendTextInput): Promise<SendMessageResult> {
    return this.send(`/devices/${deviceId}/messages`, input);
  }

  sendToChat(
    deviceId: string,
    input: SendChatInput,
    idempotencyKey: string,
  ): Promise<SendMessageResult> {
    return this.send(
      `/devices/${deviceId}/messages/chat`,
      input,
      idempotencyKey,
    );
  }

  sendGroupText(
    deviceId: string,
    input: SendGroupInput,
  ): Promise<SendMessageResult> {
    return this.send(`/devices/${deviceId}/messages/group`, input);
  }

  sendImage(
    deviceId: string,
    input: SendImageInput,
  ): Promise<SendMessageResult> {
    return this.send(`/devices/${deviceId}/messages/image`, input);
  }

  sendAudio(
    deviceId: string,
    input: SendAudioInput,
  ): Promise<SendMessageResult> {
    return this.send(`/devices/${deviceId}/messages/audio`, input);
  }

  sendVideo(
    deviceId: string,
    input: SendVideoInput,
  ): Promise<SendMessageResult> {
    return this.send(`/devices/${deviceId}/messages/video`, input);
  }

  sendDocument(
    deviceId: string,
    input: SendDocumentInput,
  ): Promise<SendMessageResult> {
    return this.send(`/devices/${deviceId}/messages/document`, input);
  }

  getStatus(
    messageId: string,
    signal?: AbortSignal,
  ): Promise<MessageStatusResult> {
    return httpClient.get<never, MessageStatusResult>(
      `/messages/${messageId}`,
      { signal },
    );
  }

  getQueueSummary(signal?: AbortSignal): Promise<QueueSummary> {
    return httpClient.get<never, QueueSummary>("/messages/queue", { signal });
  }

  listForReview(signal?: AbortSignal): Promise<ReviewMessage[]> {
    return httpClient.get<never, ReviewMessage[]>("/messages/review", {
      signal,
    });
  }

  review(
    messageId: string,
    action: ReviewAction,
  ): Promise<MessageStatusResult> {
    return httpClient.post<never, MessageStatusResult>(
      `/messages/${messageId}/${action}`,
    );
  }

  /** Every send needs an Idempotency-Key. In the Sandbox each click is a new
   *  message, so it gets a fresh one. */
  private send<TInput>(
    path: string,
    input: TInput,
    idempotencyKey = newIdempotencyKey(),
  ): Promise<SendMessageResult> {
    return httpClient.post<TInput, SendMessageResult>(path, input, {
      headers: { "Idempotency-Key": idempotencyKey },
    });
  }
}
