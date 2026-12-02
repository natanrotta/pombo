import type {
  InstagramInteraction,
  InstagramMedia,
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
  /** The ones of the device among `ids`; the others are left out. */
  getInteractions(
    deviceId: string,
    ids: string[],
    signal?: AbortSignal,
  ): Promise<InstagramInteraction[]>;
  /** The picture of a post that a comment or a mention is about. */
  previewPost(deviceId: string, mediaId: string): Promise<Blob>;
  /** The picture of what a message shares (a post, a story). */
  previewMessage(deviceId: string, messageId: string): Promise<Blob>;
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
