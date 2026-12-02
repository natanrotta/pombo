import type { Readable } from "node:stream";
import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import type { IInstagramGraphApi } from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import type { IInstagramInboxRepository } from "@modules/instagram/domain/repository/instagram-inbox-repository.interface";
import { InstagramApiError } from "@modules/instagram/domain/value-object/instagram-error";
import { isPicture } from "@modules/instagram/domain/value-object/instagram-preview";
import { GoneError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

export interface InstagramMediaDownload {
  body: Readable;
  fileName: string | null;
  /** As Meta's CDN says it. */
  mimeType: string;
}

/** Fetches the file of a message from Meta's CDN, where it stays for a while.
 *  Pingo only has where it is. `preview`: only a picture, to show inside the
 *  bubble of a share or a story mention. */
@injectable()
export class DownloadInstagramMediaUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramApiService)
    private readonly instagram: InstagramApiService,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
    @inject(DI_TOKENS.InstagramInboxRepository)
    private readonly inbox: IInstagramInboxRepository,
    @inject(DI_TOKENS.InstagramGraphApi)
    private readonly graph: IInstagramGraphApi,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
    messageId: string,
    { preview = false }: { preview?: boolean } = {},
  ): Promise<InstagramMediaDownload> {
    await this.instagram.credentials(accountId, deviceId);
    const message = await this.conversations.findMessage(
      accountId,
      deviceId,
      messageId,
    );
    if (!message) {
      throw new NotFoundError(
        "Message not found",
        undefined,
        ErrorCodes.MESSAGE_NOT_FOUND,
      );
    }
    const url = await this.inbox.findMediaUrl(deviceId, messageId);
    if (url === null) throw unavailable();
    try {
      const { body, mimeType } = await this.graph.download(url);
      if (preview && !isPicture(mimeType)) {
        body.destroy();
        throw unavailable();
      }
      return {
        body,
        fileName: message.toJSON().content?.media?.fileName ?? null,
        mimeType,
      };
    } catch (error) {
      // An URL of Meta's CDN expires.
      if (error instanceof InstagramApiError) throw unavailable();
      throw error;
    }
  }
}

const unavailable = (): GoneError =>
  new GoneError(
    "The media is no longer available",
    undefined,
    ErrorCodes.MEDIA_UNAVAILABLE,
  );
