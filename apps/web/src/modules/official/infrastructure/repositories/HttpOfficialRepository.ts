import { httpClient } from "@/core/http/httpClient";
import type { OfficialRepository } from "@/modules/official/domain/repositories/OfficialRepository";
import type {
  OfficialMedia,
  OfficialMessageStatus,
  SendOfficialInput,
  SendOfficialResult,
  UploadOptions,
} from "@/modules/official/domain/entities/OfficialMessage";

export class HttpOfficialRepository implements OfficialRepository {
  send(
    deviceId: string,
    input: SendOfficialInput,
    idempotencyKey: string,
  ): Promise<SendOfficialResult> {
    return httpClient.post<SendOfficialInput, SendOfficialResult>(
      `/official/devices/${deviceId}/messages`,
      input,
      { headers: { "Idempotency-Key": idempotencyKey } },
    );
  }

  getStatus(
    messageId: string,
    signal?: AbortSignal,
  ): Promise<OfficialMessageStatus> {
    return httpClient.get<never, OfficialMessageStatus>(
      `/official/messages/${messageId}`,
      { signal },
    );
  }

  uploadMedia(
    deviceId: string,
    file: File,
    mimeType: string,
    { onProgress, signal }: UploadOptions,
  ): Promise<OfficialMedia> {
    return httpClient.post<File, OfficialMedia>(
      `/official/devices/${deviceId}/media`,
      file,
      {
        signal,
        // Up to 100 MB: only the person decides when it took too long.
        timeout: 0,
        headers: {
          "Content-Type": mimeType,
          // A header only carries ASCII.
          "X-File-Name": encodeURIComponent(file.name),
        },
        onUploadProgress: ({ progress }) => onProgress(progress ?? 0),
      },
    );
  }
}
