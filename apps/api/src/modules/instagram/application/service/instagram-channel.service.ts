import { inject, injectable } from "tsyringe";
import type {
  MarkChatReadResponseDTO,
  SentMessageDTO,
} from "@pingo/shared-types";
import type {
  ChannelMedia,
  ChannelMessage,
  ChannelSendInput,
  ChannelSendResult,
  IChannel,
} from "@modules/conversations/domain/provider/channel.interface";
import { mediaLinkOf } from "@modules/conversations/domain/provider/channel.interface";
import { SendInstagramMessageDTOSchema } from "@modules/instagram/application/dto/instagram.dto";
import { DownloadInstagramMediaUseCase } from "@modules/instagram/application/use-case/messages/download-instagram-media.use-case";
import { MarkInstagramChatReadUseCase } from "@modules/instagram/application/use-case/messages/mark-instagram-chat-read.use-case";
import { SendInstagramMessageUseCase } from "@modules/instagram/application/use-case/messages/send-instagram-message.use-case";
import { GetInstagramMessageUseCase } from "@modules/instagram/application/use-case/messages/get-instagram-message.use-case";
import { BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

const toInstagram = (message: ChannelMessage): unknown => {
  switch (message.type) {
    case "text":
      return { type: "text", text: message.text };
    case "image":
      return { type: "image", media: { url: mediaLinkOf(message.media) } };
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
    @inject(GetInstagramMessageUseCase)
    private readonly getMessage: GetInstagramMessageUseCase,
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
      mediaUploadId:
        "media" in input.message ? input.message.media.upload?.id : undefined,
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

  async findSent(
    accountId: string,
    deviceId: string,
    messageId: string,
  ): Promise<SentMessageDTO> {
    // The message is in the chat from the send on, with the same id.
    const sent = await this.getMessage.execute(
      accountId,
      messageId,
      (owner) => owner === deviceId,
    );
    return {
      messageId: sent.messageId,
      storedMessageId: sent.messageId,
      chatId: sent.chatId,
      status: sent.status,
      failureReason: null,
      error: sent.error,
      createdAt: sent.createdAt,
      updatedAt: sent.updatedAt,
    };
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
