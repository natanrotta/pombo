import { randomUUID } from "node:crypto";
import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import type { IMessageMediaRepository } from "@modules/conversations/domain/repository/message-media-repository.interface";
import {
  avatarKey,
  baseMimeType,
  isInlineType,
  MAX_AVATAR_BYTES,
} from "@modules/conversations/domain/value-object/media-file";
import type { IStorageProvider } from "@shared/provider/storage-provider.interface";
import { readLimited } from "@shared/util/read-limited";

/**
 * Copies the photo of a chat from its channel to the storage. A new photo gets
 * a new key, so its address changes, and the file it replaces is deleted
 * here, after the chat has the new one. No photo, or one that is not an image,
 * clears it.
 */
@injectable()
export class FetchAvatarUseCase {
  constructor(
    @inject(DI_TOKENS.MessageMediaRepository)
    private readonly media: IMessageMediaRepository,
    @inject(ChannelRegistry)
    private readonly channels: ChannelRegistry,
    @inject(DI_TOKENS.StorageProvider)
    private readonly storage: IStorageProvider,
  ) {}

  async execute(chatId: string): Promise<void> {
    const target = await this.media.avatarTargetInternal(chatId);
    if (!target) return;
    const channel = this.channels.for(target.deviceType);
    if (!channel.fetchAvatar) return;
    const photo = await channel.fetchAvatar(target);
    const isImage =
      photo !== null &&
      isInlineType(photo.mimeType) &&
      baseMimeType(photo.mimeType).startsWith("image/");
    const data =
      photo && isImage ? await readLimited(photo.body, MAX_AVATAR_BYTES) : null;
    if (photo && data === null) photo.body.destroy();
    if (!photo || data === null) {
      const { replaced } = await this.media.setAvatarInternal(
        chatId,
        null,
        new Date(),
      );
      await this.forget(replaced);
      return;
    }
    const key = avatarKey(
      target.accountId,
      target.deviceId,
      chatId,
      randomUUID(),
    );
    await this.storage.upload(data, key, photo.mimeType);
    const { saved, replaced } = await this.media.setAvatarInternal(
      chatId,
      key,
      new Date(),
    );
    // The chat went away meanwhile: the new file has no row to be found by.
    await this.forget(saved ? replaced : key);
  }

  /** Best-effort: a file that stays is only unreachable. */
  private async forget(key: string | null): Promise<void> {
    if (key === null || !this.storage.isConfigured()) return;
    await this.storage.delete(key).catch(() => undefined);
  }
}
