import { inject, injectable } from "tsyringe";
import type { MarkChatReadResponseDTO } from "@pingo/shared-types";
import type {
  ChannelMedia,
  ChannelMessage,
  ChannelSendInput,
  ChannelSendResult,
  IChannel,
} from "@modules/conversations/domain/provider/channel.interface";
import { SendInstagramMessageDTOSchema } from "@modules/instagram/application/dto/instagram.dto";
import { DownloadInstagramMediaUseCase } from "@modules/instagram/application/use-case/messages/download-instagram-media.use-case";
import { MarkInstagramChatReadUseCase } from "@modules/instagram/application/use-case/messages/mark-instagram-chat-read.use-case";
import { SendInstagramMessageUseCase } from "@modules/instagram/application/use-case/messages/send-instagram-message.use-case";
import { BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

const toInstagram = (message: ChannelMessage): unknown => {
  switch (message.type) {
    case "text":
      return { type: "text", text: message.text };
    case "image":
      return { type: "image", media: { url: message.mediaUrl } };
    default:
      throw new BadRequestError(
        `Instagram cannot send a ${message.type} here`,
        undefined,
        ErrorCodes.CHANNEL_NOT_SUPPORTED,
      );
  }
};

/** Instagram's direct messages: no phone, only a chat that already exists. */
@injectable()
export class InstagramChannel implements IChannel {
  readonly type = "INSTAGRAM";

  constructor(
    @inject(SendInstagramMessageUseCase)
    private readonly sendMessage: SendInstagramMessageUseCase,
    @inject(MarkInstagramChatReadUseCase)
    private readonly markChatRead: MarkInstagramChatReadUseCase,
    @inject(DownloadInstagramMediaUseCase)
    private readonly downloadFile: DownloadInstagramMediaUseCase,
  ) {}

  async send(input: ChannelSendInput): Promise<ChannelSendResult> {
    if (/^\d+$/.test(input.to)) {
      throw new BadRequestError(
        "An Instagram account only answers a chat: pass its id",
      );
    }
    // The same limits as the REST API: bytes, https, a chat's id.
    const request = SendInstagramMessageDTOSchema.parse({
      chatId: input.to,
      message: toInstagram(input.message),
      ...(input.replyToMessageId && {
        replyToMessageId: input.replyToMessageId,
      }),
    });
    return this.sendMessage.execute({
      ...request,
      accountId: input.accountId,
      deviceId: input.deviceId,
      idempotencyKey: input.idempotencyKey,
      source: input.source,
      allowedRecipients: input.allowedRecipients,
      allowMediaUrls: input.allowMediaUrls,
      lastMessageId: input.lastMessageId,
    });
  }

  markRead(
    accountId: string,
    deviceId: string,
    chatKey: string,
    allowedRecipients: string[],
  ): Promise<MarkChatReadResponseDTO> {
    return this.markChatRead.execute(
      accountId,
      deviceId,
      chatKey,
      allowedRecipients,
    );
  }

  async downloadMedia(
    accountId: string,
    deviceId: string,
    messageId: string,
  ): Promise<ChannelMedia> {
    const { body, mimeType, fileName } = await this.downloadFile.execute(
      accountId,
      deviceId,
      messageId,
    );
    return { body, mimeType, fileName };
  }
}
