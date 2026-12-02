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

export interface InstagramRepository {
  /** A repeated key returns the first message instead of sending another. */
  send(
    deviceId: string,
    input: SendInstagramInput,
    idempotencyKey: string,
  ): Promise<SendInstagramResult>;
  uploadImage(
    deviceId: string,
    file: File,
    mimeType: string,
    options: UploadOptions,
  ): Promise<InstagramMedia>;
  /** Newest first. `before` is the previous page's `nextBefore`. */
  listInteractions(
    input: ListInteractionsInput,
    signal?: AbortSignal,
  ): Promise<InstagramInteractionsPage>;
  /** A repeated key returns the first answer instead of posting another. */
  reply(
    interaction: Pick<InstagramInteraction, "id" | "deviceId">,
    input: ReplyInteractionInput,
    idempotencyKey: string,
  ): Promise<InstagramInteraction>;
  hide(
    interaction: Pick<InstagramInteraction, "id" | "deviceId">,
    hidden: boolean,
  ): Promise<InstagramInteraction>;
}
