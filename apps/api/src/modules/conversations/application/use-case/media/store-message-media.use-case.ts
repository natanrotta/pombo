import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import type { IMediaUploadsRepository } from "@modules/conversations/domain/repository/media-uploads-repository.interface";
import type {
  IMessageMediaRepository,
  MessageMedia,
} from "@modules/conversations/domain/repository/message-media-repository.interface";
import {
  MAX_STORED_MEDIA_BYTES,
  mediaKey,
} from "@modules/conversations/domain/value-object/media-file";
import { AppError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { IStorageProvider } from "@shared/provider/storage-provider.interface";
import { readLimited } from "@shared/util/read-limited";

/** What the channel answers when it cannot give the file any more. */
const isGone = (error: unknown): boolean =>
  error instanceof AppError &&
  (error.code === ErrorCodes.MEDIA_UNAVAILABLE ||
    error.code === ErrorCodes.MESSAGE_NOT_FOUND);

/**
 * Copies the file of a message to the storage, where it stays for good: from
 * the upload it was sent with when there is one, else from its channel. Any
 * other error is thrown, so the queue tries again.
 */
@injectable()
export class StoreMessageMediaUseCase {
  constructor(
    @inject(DI_TOKENS.MessageMediaRepository)
    private readonly media: IMessageMediaRepository,
    @inject(ChannelRegistry)
    private readonly channels: ChannelRegistry,
    @inject(DI_TOKENS.StorageProvider)
    private readonly storage: IStorageProvider,
    @inject(DI_TOKENS.MediaUploadsRepository)
    private readonly uploads: IMediaUploadsRepository,
  ) {}

  async execute(mediaId: string): Promise<void> {
    const media = await this.media.findInternal(mediaId);
    if (media?.status !== "pending") return;
    if (await this.copyUpload(media)) return;
    let file;
    try {
      file = await this.channels
        .for(media.deviceType)
        .downloadMedia(media.accountId, media.deviceId, media.messageId);
    } catch (error) {
      if (!isGone(error)) throw error;
      await this.media.settleInternal(mediaId, "UNAVAILABLE");
      return;
    }
    const data = await readLimited(file.body, MAX_STORED_MEDIA_BYTES);
    if (data === null) {
      await this.media.settleInternal(mediaId, "NOT_STORED");
      return;
    }
    const storageKey = mediaKey(media.accountId, media.deviceId, mediaId);
    await this.storage.upload(data, storageKey, file.mimeType);
    await this.keep(media, {
      storageKey,
      sizeBytes: data.length,
      mimeType: file.mimeType,
    });
  }

  /** Its own copy of the upload, inside the storage: the upload may be sent
   *  again, and is deleted on its own. False when it has none any more. */
  private async copyUpload(media: MessageMedia): Promise<boolean> {
    if (!media.uploadId) return false;
    const upload = await this.uploads.findInternal(media.uploadId);
    // The same account only: the column is not a foreign key.
    if (upload?.accountId !== media.accountId) return false;
    const storageKey = mediaKey(media.accountId, media.deviceId, media.id);
    await this.storage.copy(upload.storageKey, storageKey);
    await this.keep(media, {
      storageKey,
      sizeBytes: upload.sizeBytes,
      mimeType: upload.mimeType,
    });
    return true;
  }

  private async keep(
    media: MessageMedia,
    stored: { storageKey: string; sizeBytes: number; mimeType: string },
  ): Promise<void> {
    const kept = await this.media.markStoredInternal(
      media.id,
      stored,
      new Date(),
    );
    // The message was deleted meanwhile: its file goes too.
    if (!kept) {
      await this.media.forgetInternal({
        storageKey: stored.storageKey,
        accountId: media.accountId,
        source: "message_media",
      });
    }
  }
}
