import { httpClient } from "@/core/http/httpClient";
import type { InstagramRepository } from "@/modules/instagram/domain/repositories/InstagramRepository";
import type {
  InstagramInteraction,
  ReplyInteractionInput,
} from "@/modules/instagram/domain/entities/Instagram";

/** The most ids `POST …/interactions/by-ids` takes at once. */
const BY_IDS_LIMIT = 100;

type InteractionRef = Pick<InstagramInteraction, "id" | "deviceId">;

const interactionPath = ({ id, deviceId }: InteractionRef) =>
  `/instagram/devices/${deviceId}/interactions/${id}`;

export class HttpInstagramRepository implements InstagramRepository {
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
