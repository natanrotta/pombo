import type {
  OfficialMedia,
  OfficialMessageStatus,
  SendOfficialInput,
  SendOfficialResult,
  UploadOptions,
} from "@/modules/official/domain/entities/OfficialMessage";

export interface OfficialRepository {
  /** A repeated key returns the first message instead of sending another. */
  send(
    deviceId: string,
    input: SendOfficialInput,
    idempotencyKey: string,
  ): Promise<SendOfficialResult>;
  getStatus(
    messageId: string,
    signal?: AbortSignal,
  ): Promise<OfficialMessageStatus>;
  uploadMedia(
    deviceId: string,
    file: File,
    mimeType: string,
    options: UploadOptions,
  ): Promise<OfficialMedia>;
}
