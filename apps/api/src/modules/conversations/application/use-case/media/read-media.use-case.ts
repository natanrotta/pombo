import type { Readable } from "node:stream";
import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type {
  IMessageMediaRepository,
  MessageMedia,
} from "@modules/conversations/domain/repository/message-media-repository.interface";
import {
  baseMimeType,
  isInlineType,
  MEDIA_LINK_SECONDS,
} from "@modules/conversations/domain/value-object/media-file";
import { GoneError, InternalError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { ICacheProvider } from "@shared/provider/cache-provider.interface";
import type { IStorageProvider } from "@shared/provider/storage-provider.interface";
import { cachedInlineUrl } from "@shared/util/cached-inline-url";

/** A stored file is a short-lived link to the storage, or its bytes; one that
 *  is not stored is read live from its channel. */
export type MediaRead =
  | { kind: "link"; url: string }
  | {
      kind: "file";
      body: Readable;
      /** Declared by the sender: shown only when it runs nothing. */
      mimeType: string;
      fileName: string | null;
    };

export type MediaFile = Extract<MediaRead, { kind: "file" }>;

const notFound = (): NotFoundError =>
  new NotFoundError("Media not found", undefined, ErrorCodes.MEDIA_NOT_FOUND);

const unavailable = (): GoneError =>
  new GoneError(
    "The media is no longer available",
    undefined,
    ErrorCodes.MEDIA_UNAVAILABLE,
  );

/** The file of a message, or the photo of a chat, of the caller's account. */
@injectable()
export class ReadMediaUseCase {
  constructor(
    @inject(DI_TOKENS.MessageMediaRepository)
    private readonly media: IMessageMediaRepository,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
    @inject(ChannelRegistry)
    private readonly channels: ChannelRegistry,
    @inject(DI_TOKENS.StorageProvider)
    private readonly storage: IStorageProvider,
    @inject(DI_TOKENS.CacheProvider)
    private readonly cache: ICacheProvider,
  ) {}

  async execute(accountId: string, mediaId: string): Promise<MediaRead> {
    const media = await this.media.find(accountId, mediaId);
    if (!media) throw notFound();
    return this.read(media, "link");
  }

  /** By the message, for the routes that know only that. Always the bytes,
   *  since a script that fetches it cannot follow a link to the storage. */
  async byMessage(
    accountId: string,
    deviceId: string,
    messageId: string,
  ): Promise<MediaFile> {
    const media = await this.media.findByMessage(
      accountId,
      deviceId,
      messageId,
    );
    // Every message with media has a row (`message_media_create`).
    if (!media) throw notFound();
    const read = await this.read(media, "file");
    if (read.kind !== "file")
      throw new InternalError("A file read returned a link");
    return read;
  }

  /** The same link while it has time left, so the browser keeps the photo. */
  async avatar(accountId: string, chatId: string): Promise<MediaRead> {
    const avatar = await this.media.findAvatar(accountId, chatId);
    if (!avatar || !this.storage.isConfigured()) throw notFound();
    const url = await cachedInlineUrl(
      this.cache,
      this.storage,
      avatar.storageKey,
      MEDIA_LINK_SECONDS,
    );
    return { kind: "link", url };
  }

  private async read(
    media: MessageMedia,
    stored: "link" | "file",
  ): Promise<MediaRead> {
    if (media.status === "unavailable") throw unavailable();
    const message = await this.conversations.findMessage(
      media.accountId,
      media.deviceId,
      media.messageId,
    );
    if (!message) throw notFound();
    const json = message.toJSON();
    // Its file goes with it (`message_media_revoke`); this covers the moment between.
    if (json.deletedAt) throw unavailable();
    const fileName = json.content?.media?.fileName ?? null;
    if (
      media.status === "stored" &&
      media.storageKey &&
      this.storage.isConfigured()
    ) {
      if (stored === "file") {
        return {
          kind: "file",
          body: await this.storage.getDownloadStream(media.storageKey),
          mimeType: media.mimeType ?? "application/octet-stream",
          fileName,
        };
      }
      const inline = isInlineType(media.mimeType);
      const url = await this.storage.getSignedUrl(
        media.storageKey,
        MEDIA_LINK_SECONDS,
        {
          disposition: inline ? "inline" : "attachment",
          // The sender declared the stored type: an untrusted one is bytes.
          contentType: inline
            ? baseMimeType(media.mimeType)
            : "application/octet-stream",
          ...(fileName && { fileName }),
        },
      );
      return { kind: "link", url };
    }
    const file = await this.channels
      .for(media.deviceType)
      .downloadMedia(media.accountId, media.deviceId, media.messageId);
    return {
      kind: "file",
      body: file.body,
      mimeType: file.mimeType,
      fileName: file.fileName ?? fileName,
    };
  }
}
