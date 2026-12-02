import { httpClient } from "@/core/http/httpClient";
import type { InstagramRepository } from "@/modules/instagram/domain/repositories/InstagramRepository";
import type {
  InstagramInteraction,
  InstagramInteractionsPage,
  InstagramMedia,
  ListInteractionsInput,
  ReplyInteractionInput,
  SendInstagramInput,
  SendInstagramResult,
  UploadOptions,
} from "@/modules/instagram/domain/entities/Instagram";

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

  // A POST, so that nothing somebody wrote ends up in a URL.
  listInteractions(
    input: ListInteractionsInput,
    signal?: AbortSignal,
  ): Promise<InstagramInteractionsPage> {
    return httpClient.post<ListInteractionsInput, InstagramInteractionsPage>(
      "/instagram/interactions/list",
      input,
      { signal },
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
