import { inject, injectable } from "tsyringe";
import type {
  MarkChatReadResponseDTO,
  SentMessageDTO,
} from "@pingo/shared-types";
import type {
  AvatarTarget,
  ChannelMedia,
  ChannelMessage,
  ChannelResendInput,
  ChannelSendInput,
  ChannelSendResult,
  IChannel,
  ReadReceiptTarget,
} from "@modules/conversations/domain/provider/channel.interface";
import {
  mediaLinkOf,
  mediaOf,
  sentFileOf,
} from "@modules/conversations/domain/provider/channel.interface";
import { SendInstagramMessageDTOSchema } from "@modules/instagram/application/dto/instagram.dto";
import { DownloadInstagramMediaUseCase } from "@modules/instagram/application/use-case/messages/download-instagram-media.use-case";
import { FetchInstagramAvatarUseCase } from "@modules/instagram/application/use-case/messages/fetch-instagram-avatar.use-case";
import { MarkInstagramChatReadUseCase } from "@modules/instagram/application/use-case/messages/mark-instagram-chat-read.use-case";
import { SendInstagramReadReceiptUseCase } from "@modules/instagram/application/use-case/messages/send-instagram-read-receipt.use-case";
import { SendInstagramMessageUseCase } from "@modules/instagram/application/use-case/messages/send-instagram-message.use-case";
import { GetInstagramMessageUseCase } from "@modules/instagram/application/use-case/messages/get-instagram-message.use-case";
import { BadRequestError, ValidationError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

const notSupported = (what: string): BadRequestError =>
  new BadRequestError(
    `Instagram cannot send ${what}`,
    undefined,
    ErrorCodes.CHANNEL_NOT_SUPPORTED,
  );

/** Instagram's quick replies and button template have neither. */
const assertNoFrame = (message: { header?: string; footer?: string }) => {
  if (message.header || message.footer) {
    throw notSupported("a header or a footer");
  }
};

/** As the Instagram module names it. Its schema then checks Meta's limits. */
const toInstagram = (message: ChannelMessage): unknown => {
  // Meta takes no caption with a file: it would be lost.
  if ("caption" in message && message.caption) {
    throw notSupported("a caption with a file: send the text on its own");
  }
  switch (message.type) {
    case "text":
      return { type: "text", text: message.text };
    case "image":
    case "gif":
    case "video":
    case "audio":
      return { type: message.type, media: { url: mediaLinkOf(message.media) } };
    case "document": {
      const fileName = message.fileName ?? message.media.upload?.fileName;
      return {
        type: "document",
        media: { url: mediaLinkOf(message.media) },
        ...(fileName && { fileName: fileName.slice(0, 240) }),
      };
    }
    case "heart":
      return { type: "heart" };
    case "buttons":
      assertNoFrame(message);
      return { type: "buttons", text: message.text, buttons: message.buttons };
    case "cta_url":
      assertNoFrame(message);
      return {
        type: "cta_url",
        text: message.text,
        buttonText: message.buttonText,
        url: message.url,
      };
    case "reaction":
      return {
        type: "reaction",
        messageId: message.targetMessageId,
        emoji: message.emoji,
      };
    // Refused by the registry first (`CHANNEL_CAPABILITIES`).
    case "sticker":
    case "location":
    case "contacts":
    case "list":
    case "template":
      throw notSupported(`a ${message.type}`);
    default: {
      // A new type of `ChannelMessage` fails to compile here until it is
      // mapped; at run time, a stray one is refused.
      const unknown: never = message;
      throw notSupported(`a ${(unknown as { type: string }).type}`);
    }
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
    @inject(FetchInstagramAvatarUseCase)
    private readonly fetchPhoto: FetchInstagramAvatarUseCase,
    @inject(SendInstagramReadReceiptUseCase)
    private readonly readReceipt: SendInstagramReadReceiptUseCase,
  ) {}

  sendReadReceipt(target: ReadReceiptTarget): Promise<void> {
    return this.readReceipt.execute(target);
  }

  async send(input: ChannelSendInput): Promise<ChannelSendResult> {
    if (/^\d+$/.test(input.to)) {
      throw new BadRequestError(
        "An Instagram account only answers a chat: pass its id",
      );
    }
    const upload = mediaOf(input.message)?.upload;
    // The registry checks a gif's upload as the image it goes as (jpeg, png
    // or gif); sent as a gif, it must also be a GIF.
    if (input.message.type === "gif" && upload?.mimeType !== undefined) {
      if (upload.mimeType !== "image/gif") {
        throw new BadRequestError(
          "Instagram sends a gif from a GIF file",
          undefined,
          ErrorCodes.FILE_INVALID_TYPE,
        );
      }
    }
    // The same limits as the REST API: Meta's, bytes, https, a chat's id.
    const parsed = SendInstagramMessageDTOSchema.safeParse({
      chatId: input.to,
      message: toInstagram(input.message),
      ...(input.replyToMessageId && {
        replyToMessageId: input.replyToMessageId,
      }),
    });
    if (!parsed.success) {
      throw new ValidationError(
        "Instagram does not take this message",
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
      mediaUploadId: upload?.id,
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
      // A reaction is no message: it shows on its target.
      storedMessageId: sent.isReaction ? null : sent.messageId,
      chatId: sent.chatId,
      status: sent.status,
      failureReason: null,
      error: sent.error,
      createdAt: sent.createdAt,
      updatedAt: sent.updatedAt,
    };
  }

  /** The photo of who wrote in the Direct; Meta's URL expires, so the avatar
   *  queue keeps a copy. */
  async fetchAvatar(target: AvatarTarget): Promise<ChannelMedia | null> {
    const photo = await this.fetchPhoto.execute(target.deviceId, target.igsid);
    return photo && { ...photo, fileName: null };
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
