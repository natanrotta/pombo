import { inject, injectable } from "tsyringe";
import type { MarkChatReadResponseDTO } from "@pingo/shared-types";
import type {
  ChannelMedia,
  ChannelMessage,
  ChannelSendInput,
  ChannelSendResult,
  IChannel,
} from "@modules/conversations/domain/provider/channel.interface";
import { SendOfficialMessageDTOSchema } from "@modules/whatsapp-official/application/dto/official-message.dto";
import { DownloadOfficialMediaUseCase } from "@modules/whatsapp-official/application/use-case/messages/download-official-media.use-case";
import { MarkOfficialChatReadUseCase } from "@modules/whatsapp-official/application/use-case/messages/mark-official-chat-read.use-case";
import { SendOfficialMessageUseCase } from "@modules/whatsapp-official/application/use-case/messages/send-official-message.use-case";
import { BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

const toOfficial = (message: ChannelMessage): unknown => {
  switch (message.type) {
    case "text":
      return { type: "text", text: message.text };
    case "image":
      return {
        type: "image",
        media: { url: message.mediaUrl },
        ...(message.caption && { caption: message.caption }),
      };
    case "audio":
      return { type: "audio", media: { url: message.mediaUrl } };
    case "document":
      return {
        type: "document",
        media: { url: message.mediaUrl },
        fileName: message.fileName ?? "file",
        ...(message.caption && { caption: message.caption }),
      };
    default:
      throw new BadRequestError(
        `An official number cannot send a ${message.type} here`,
        undefined,
        ErrorCodes.CHANNEL_NOT_SUPPORTED,
      );
  }
};

/** Meta's Cloud API: its own queue, the 24 h window and templates. */
@injectable()
export class OfficialChannel implements IChannel {
  readonly type = "WHATSAPP_OFFICIAL";

  constructor(
    @inject(SendOfficialMessageUseCase)
    private readonly sendMessage: SendOfficialMessageUseCase,
    @inject(MarkOfficialChatReadUseCase)
    private readonly markChatRead: MarkOfficialChatReadUseCase,
    @inject(DownloadOfficialMediaUseCase)
    private readonly downloadFile: DownloadOfficialMediaUseCase,
  ) {}

  async send(input: ChannelSendInput): Promise<ChannelSendResult> {
    // The same limits as the REST API: https only, sizes, a chat's id.
    const request = SendOfficialMessageDTOSchema.parse({
      // Only digits are a phone; anything else is a chat's id.
      to: /^\d+$/.test(input.to) ? { phone: input.to } : { chatId: input.to },
      message: toOfficial(input.message),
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
    return {
      body,
      mimeType: mimeType ?? "application/octet-stream",
      fileName,
    };
  }
}
