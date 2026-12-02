import { httpClient } from "@/core/http/httpClient";
import type { InstagramRepository } from "@/modules/instagram/domain/repositories/InstagramRepository";
import type {
  InstagramInteraction,
  InstagramMedia,
  ReplyInteractionInput,
  SendInstagramInput,
  SendInstagramResult,
  UploadOptions,
} from "@/modules/instagram/domain/entities/Instagram";

/** The most ids `POST …/interactions/by-ids` takes at once. */
const BY_IDS_LIMIT = 100;

type InteractionRef = Pick<InstagramInteraction, "id" | "deviceId">;

const interactionPath = ({ id, deviceId }: InteractionRef) =>
  `/instagram/devices/${deviceId}/interactions/${id}`;

export class HttpInstagramRepository implements InstagramRepository {
  send(
    deviceId: string,
    input: SendInstagramInput,
    idempotencyKey: string,
  ): Promise<SendInstagramResult> {
    return httpClient.post<SendInstagramInput, SendInstagramResult>(
      `/instagram/devices/${deviceId}/messages`,
      input,
      { headers: { "Idempotency-Key": idempotencyKey } },
    );
  }

  uploadImage(
    deviceId: string,
    file: File,
    mimeType: string,
    { onProgress, signal }: UploadOptions,
  ): Promise<InstagramMedia> {
    return httpClient.post<File, InstagramMedia>(
      `/instagram/devices/${deviceId}/media`,
      file,
      {
        signal,
        // Only the person decides when it took too long.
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

  /** The API reads at most `BY_IDS_LIMIT` per call: more go in several. */
  async getInteractions(
    deviceId: string,
    ids: string[],
    signal?: AbortSignal,
  ): Promise<InstagramInteraction[]> {
    const chunks: string[][] = [];
    for (let start = 0; start < ids.length; start += BY_IDS_LIMIT) {
      chunks.push(ids.slice(start, start + BY_IDS_LIMIT));
    }
    const pages = await Promise.all(
      chunks.map((chunk) =>
        httpClient.post<{ ids: string[] }, InstagramInteraction[]>(
          `/instagram/devices/${deviceId}/interactions/by-ids`,
          { ids: chunk },
          { signal },
        ),
      ),
    );
    return pages.flat();
  }

  previewPost(deviceId: string, mediaId: string): Promise<Blob> {
    return httpClient.get<never, Blob>(
      `/instagram/devices/${deviceId}/posts/${mediaId}/preview`,
      { responseType: "blob" },
    );
  }

  previewMessage(deviceId: string, messageId: string): Promise<Blob> {
    return httpClient.get<never, Blob>(
      `/instagram/devices/${deviceId}/media/${messageId}/preview`,
      { responseType: "blob" },
    );
  }

  reply(
    interaction: InteractionRef,
    input: ReplyInteractionInput,
    idempotencyKey: string,
  ): Promise<InstagramInteraction> {
    return httpClient.post<ReplyInteractionInput, InstagramInteraction>(
      `${interactionPath(interaction)}/reply`,
      input,
      { headers: { "Idempotency-Key": idempotencyKey } },
    );
  }

  hide(
    interaction: InteractionRef,
    hidden: boolean,
  ): Promise<InstagramInteraction> {
    return httpClient.post<{ hidden: boolean }, InstagramInteraction>(
      `${interactionPath(interaction)}/hide`,
      { hidden },
    );
  }
}
