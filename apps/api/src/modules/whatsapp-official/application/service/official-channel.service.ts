import { inject, injectable } from "tsyringe";
import type {
  MarkChatReadResponseDTO,
  SentMessageDTO,
} from "@pingo/shared-types";
import type {
  ChannelMedia,
  ChannelMessage,
  ChannelResendInput,
  ChannelSendInput,
  ChannelSendResult,
  IChannel,
  ReadReceiptTarget,
  StartChatInput,
} from "@modules/conversations/domain/provider/channel.interface";
import {
  mediaLinkOf,
  mediaOf,
  sentFileOf,
} from "@modules/conversations/domain/provider/channel.interface";
import { SendOfficialMessageDTOSchema } from "@modules/whatsapp-official/application/dto/official-message.dto";
import { DownloadOfficialMediaUseCase } from "@modules/whatsapp-official/application/use-case/messages/download-official-media.use-case";
import { MarkOfficialChatReadUseCase } from "@modules/whatsapp-official/application/use-case/messages/mark-official-chat-read.use-case";
import { SendOfficialMessageUseCase } from "@modules/whatsapp-official/application/use-case/messages/send-official-message.use-case";
import { SendOfficialReadReceiptUseCase } from "@modules/whatsapp-official/application/use-case/messages/send-official-read-receipt.use-case";
import { GetOfficialMessageUseCase } from "@modules/whatsapp-official/application/use-case/messages/get-official-message.use-case";
import { StartOfficialChatUseCase } from "@modules/whatsapp-official/application/use-case/messages/start-official-chat.use-case";
import { BadRequestError, ValidationError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

const toOfficial = (message: ChannelMessage): unknown => {
  switch (message.type) {
    case "text":
      return { type: "text", text: message.text };
    case "image":
      return {
        type: "image",
        media: { url: mediaLinkOf(message.media) },
        ...(message.caption && { caption: message.caption }),
      };
    case "audio":
    case "sticker":
      return {
        type: message.type,
        media: { url: mediaLinkOf(message.media) },
      };
    // Meta has no GIF: it goes as the video it is.
    case "video":
    case "gif":
      return {
        type: "video",
        media: { url: mediaLinkOf(message.media) },
        ...(message.caption && { caption: message.caption }),
      };
    case "location":
    case "contacts":
    case "buttons":
    case "list":
    case "cta_url":
      return message;
    case "reaction":
      return {
        type: "reaction",
        messageId: message.targetMessageId,
        emoji: message.emoji,
      };
    case "document":
      return {
        type: "document",
        media: { url: mediaLinkOf(message.media) },
        fileName: message.fileName ?? message.media.upload?.fileName ?? "file",
        ...(message.caption && { caption: message.caption }),
      };
    case "template":
      return {
        type: "template",
        templateId: message.templateId,
        variables: message.variables,
        ...(message.headerMedia && {
          headerMedia: { url: mediaLinkOf(message.headerMedia) },
        }),
      };
    case "heart":
      // Refused by the registry first: the heart is Instagram's.
      throw new BadRequestError(
        "An official number cannot send a heart",
        undefined,
        ErrorCodes.CHANNEL_NOT_SUPPORTED,
      );
    default: {
      // A new type of `ChannelMessage` fails to compile here until it is
      // mapped; at run time, a stray one is refused.
      const unknown: never = message;
      throw new BadRequestError(
        `An official number cannot send a ${(unknown as { type: string }).type}`,
        undefined,
        ErrorCodes.CHANNEL_NOT_SUPPORTED,
      );
    }
  }
};

const uploadOf = (message: ChannelMessage): string | undefined =>
  mediaOf(message)?.upload?.id;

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
    @inject(GetOfficialMessageUseCase)
    private readonly getMessage: GetOfficialMessageUseCase,
    @inject(SendOfficialReadReceiptUseCase)
    private readonly readReceipt: SendOfficialReadReceiptUseCase,
    @inject(StartOfficialChatUseCase)
    private readonly startOfficialChat: StartOfficialChatUseCase,
  ) {}

  startChat(input: StartChatInput): Promise<{ chatId: string }> {
    return this.startOfficialChat.execute(input);
  }

  sendReadReceipt(target: ReadReceiptTarget): Promise<void> {
    return this.readReceipt.execute(target);
  }

  async send(input: ChannelSendInput): Promise<ChannelSendResult> {
    // The same limits as the REST API: https only, sizes, a chat's id, and
    // its own number of buttons (the public schemas take any channel's).
    const parsed = SendOfficialMessageDTOSchema.safeParse({
      // Only digits are a phone; anything else is a chat's id.
      to: /^\d+$/.test(input.to) ? { phone: input.to } : { chatId: input.to },
      message: toOfficial(input.message),
      ...(input.replyToMessageId && {
        replyToMessageId: input.replyToMessageId,
      }),
    });
    if (!parsed.success) {
      throw new ValidationError(
        "An official number does not take this message",
        parsed.error.flatten(),
      );
    }
    const request = parsed.data;
    return this.sendMessage.execute({
      ...request,
      accountId: input.accountId,
      deviceId: input.deviceId,
      idempotencyKey: input.idempotencyKey,
      source: input.source,
      allowedRecipients: input.allowedRecipients,
      allowMediaUrls: input.allowMediaUrls,
      lastMessageId: input.lastMessageId,
      mediaUploadId: uploadOf(input.message),
      mediaFile: sentFileOf(mediaOf(input.message)) ?? undefined,
      userId: input.userId,
    });
  }

  resend(input: ChannelResendInput): Promise<ChannelSendResult> {
    return this.sendMessage.resend(input);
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
    return {
      body,
      mimeType: mimeType ?? "application/octet-stream",
      fileName,
    };
  }
}
