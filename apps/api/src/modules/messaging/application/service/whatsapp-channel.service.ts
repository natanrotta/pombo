import { Readable } from "node:stream";
import { inject, injectable } from "tsyringe";
import type { MarkChatReadResponseDTO } from "@pingo/shared-types";
import {
  DownloadMediaUseCase,
  MarkChatReadUseCase,
} from "@modules/conversations/application/use-case/conversations";
import type {
  ChannelMedia,
  ChannelMessage,
  ChannelSendInput,
  ChannelSendResult,
  IChannel,
} from "@modules/conversations/domain/provider/channel.interface";
import { SendMessageUseCase } from "@modules/messaging/application/use-case/messages/send-message.use-case";
import type { OutgoingMessage } from "@modules/messaging/domain/value-object/outgoing-content";

const toOutgoing = (
  message: ChannelMessage,
  quotedMessageId: string | undefined,
): OutgoingMessage => {
  switch (message.type) {
    case "text":
      return { type: "text", text: message.text, quotedMessageId };
    case "reaction":
      return {
        type: "reaction",
        emoji: message.emoji,
        targetMessageId: message.targetMessageId,
      };
    default:
      return {
        type: message.type,
        media: message.mediaUrl,
        caption: message.caption,
        fileName: message.fileName,
        quotedMessageId,
      };
  }
};

/** The WhatsApp of a QR code: the outbox and the connector. */
@injectable()
export class WhatsAppChannel implements IChannel {
  readonly type = "WHATSAPP";

  constructor(
    @inject(SendMessageUseCase)
    private readonly sendMessage: SendMessageUseCase,
    @inject(MarkChatReadUseCase)
    private readonly markChatRead: MarkChatReadUseCase,
    @inject(DownloadMediaUseCase)
    private readonly downloadFile: DownloadMediaUseCase,
  ) {}

  send(input: ChannelSendInput): Promise<ChannelSendResult> {
    return this.sendMessage.execute({
      accountId: input.accountId,
      deviceId: input.deviceId,
      // A chat's key is never taken for a phone: only digits are one.
      recipient: /^\d+$/.test(input.to)
        ? { phone: input.to }
        : { chatJid: input.to },
      message: toOutgoing(input.message, input.replyToMessageId),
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
    const { data, mimeType, fileName } = await this.downloadFile.execute(
      accountId,
      deviceId,
      messageId,
    );
    return { body: Readable.from([data]), mimeType, fileName };
  }
}
