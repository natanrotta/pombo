import { httpClient } from "@/core/http/httpClient";
import type { MessagingRepository } from "@/modules/messaging/domain/repositories/MessagingRepository";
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

// The httpClient response interceptor unwraps `{ ok, data }` → each call
// resolves to the inner `data` directly.
export class HttpMessagingRepository implements MessagingRepository {
  sendToChat(
    deviceId: string,
    input: SendChatInput,
    idempotencyKey: string,
  ): Promise<SendMessageResult> {
    return httpClient.post<SendChatInput, SendMessageResult>(
      `/devices/${deviceId}/messages/chat`,
      input,
      { headers: { "Idempotency-Key": idempotencyKey } },
    );
  }

  send(
    deviceId: string,
    input: SendDeviceMessageInput,
    idempotencyKey: string,
  ): Promise<SentMessageAck> {
    return httpClient.post<SendDeviceMessageInput, SentMessageAck>(
      `/devices/${deviceId}/messages`,
      input,
      { headers: { "Idempotency-Key": idempotencyKey } },
    );
  }

  getSent(
    deviceId: string,
    messageId: string,
    signal?: AbortSignal,
  ): Promise<SentMessage> {
    return httpClient.get<never, SentMessage>(
      `/devices/${deviceId}/messages/${messageId}`,
      { signal },
    );
  }

  uploadMedia(
    file: File,
    mimeType: string,
    { onProgress, signal }: UploadOptions,
  ): Promise<UploadedMedia> {
    return httpClient.post<File, UploadedMedia>("/media", file, {
      signal,
      // Up to 100 MB: only the person decides when it took too long.
      timeout: 0,
      headers: {
        "Content-Type": mimeType,
        // A header only carries ASCII.
        "X-File-Name": encodeURIComponent(file.name),
      },
      onUploadProgress: ({ progress }) => onProgress(progress ?? 0),
    });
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
}
