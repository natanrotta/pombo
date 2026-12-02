import type { Readable } from "node:stream";
import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import type { IMetaCloudApi } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import type { IOfficialInboxRepository } from "@modules/whatsapp-official/domain/repository/official-inbox-repository.interface";
import { MetaApiError } from "@modules/whatsapp-official/domain/value-object/meta-error";
import { mediaIdOf } from "@modules/whatsapp-official/domain/value-object/official-outgoing";
import { GoneError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

export interface OfficialMediaDownload {
  body: Readable;
  fileName: string | null;
  /** As Meta described it when the message arrived. */
  mimeType: string | null;
}

/** Fetches the file of a message from Meta, which keeps a received one for 7
 *  days. Pingo only has its description. */
@injectable()
export class DownloadOfficialMediaUseCase {
  constructor(
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
    @inject(DI_TOKENS.OfficialInboxRepository)
    private readonly inbox: IOfficialInboxRepository,
    @inject(DI_TOKENS.MetaCloudApi)
    private readonly meta: IMetaCloudApi,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
    messageId: string,
  ): Promise<OfficialMediaDownload> {
    const credentials = await this.official.credentials(accountId, deviceId);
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
    const mediaId = message.hasMedia
      ? mediaIdOf(await this.inbox.findRaw(deviceId, messageId))
      : null;
    if (mediaId === null) throw unavailable();
    try {
      const { body } = await this.official.call(credentials, (token) =>
        this.meta.downloadMedia(token, credentials.phoneNumberId, mediaId),
      );
      const { fileName, mimeType } = message.toJSON().content?.media ?? {};
      return { body, fileName: fileName ?? null, mimeType: mimeType ?? null };
    } catch (error) {
      // Meta answers an id that expired as if the request were wrong.
      if (
        error instanceof MetaApiError &&
        (error.reason === "invalid_request" || error.metaCode === null)
      ) {
        throw unavailable();
      }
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
