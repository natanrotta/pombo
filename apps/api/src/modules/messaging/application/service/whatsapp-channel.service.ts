import { Readable } from "node:stream";
import { inject, injectable } from "tsyringe";
import type {
  MarkChatReadResponseDTO,
  SentMessageDTO,
} from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { isCarrier } from "@core/database/reaction-carrier";
import { AppError, BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import {
  DownloadMediaUseCase,
  MarkChatReadUseCase,
} from "@modules/conversations/application/use-case/conversations";
import type {
  AvatarTarget,
  ChannelDeleteInput,
  ChannelResendInput,
  ChannelMedia,
  ChannelMessage,
  ChannelSendInput,
  ChannelSendResult,
  IChannel,
  ReadReceiptTarget,
  StartChatInput,
} from "@modules/conversations/domain/provider/channel.interface";
import {
  mediaLinkOf,
  sentFileOf,
} from "@modules/conversations/domain/provider/channel.interface";
import type { IWhatsAppGateway } from "@modules/devices/domain/provider/whatsapp-gateway.interface";
import { GetMessageStatusUseCase } from "@modules/messaging/application/use-case/messages/get-message-status.use-case";
import { StartWhatsAppChatUseCase } from "@modules/messaging/application/use-case/messages/start-whatsapp-chat.use-case";
import {
  type SendRecipient,
  SendMessageUseCase,
} from "@modules/messaging/application/use-case/messages/send-message.use-case";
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
    case "location":
      return { type: "location", location: message.location, quotedMessageId };
    case "contacts":
      return { type: "contacts", contacts: message.contacts, quotedMessageId };
    case "template":
    case "buttons":
    case "list":
    case "cta_url":
    case "heart":
      // Refused by the registry first (`CHANNEL_CAPABILITIES`): no templates,
      // no buttons on a QR code (they get a number banned), and the heart is
      // Instagram's.
      throw new BadRequestError(
        `A WhatsApp device of a QR code cannot send a ${message.type}`,
        undefined,
        ErrorCodes.CHANNEL_NOT_SUPPORTED,
      );
    default:
      return {
        type: message.type,
        media: mediaLinkOf(message.media),
        uploadId: message.media.upload?.id,
        file: sentFileOf(message.media) ?? undefined,
        caption: message.caption,
        fileName:
          message.fileName ?? message.media.upload?.fileName ?? undefined,
        quotedMessageId,
      };
  }
};

// A chat's key is never taken for a phone: only digits are one.
const recipientOf = (to: string): SendRecipient =>
  /^\d+$/.test(to) ? { phone: to } : { chatJid: to };

/** The WhatsApp of a QR code: a PENDING message, which the connector sends. */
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
    @inject(GetMessageStatusUseCase)
    private readonly messageStatus: GetMessageStatusUseCase,
    @inject(DI_TOKENS.WhatsAppGateway)
    private readonly gateway: IWhatsAppGateway,
    @inject(StartWhatsAppChatUseCase)
    private readonly startWhatsAppChat: StartWhatsAppChatUseCase,
  ) {}

  startChat(input: StartChatInput): Promise<{ chatId: string }> {
    return this.startWhatsAppChat.execute(input);
  }

  send(input: ChannelSendInput): Promise<ChannelSendResult> {
    return this.sendMessage.execute({
      accountId: input.accountId,
      deviceId: input.deviceId,
      recipient: recipientOf(input.to),
      message: toOutgoing(input.message, input.replyToMessageId),
      idempotencyKey: input.idempotencyKey,
      source: input.source,
      allowedRecipients: input.allowedRecipients,
      allowMediaUrls: input.allowMediaUrls,
      lastMessageId: input.lastMessageId,
      userId: input.userId,
    });
  }

  resend(input: ChannelResendInput): Promise<ChannelSendResult> {
    return this.sendMessage.resend(input);
  }

  /** A revoke, queued and paced like any send. The use case checks that it is
   *  one of ours, recent enough. */
  deleteForEveryone(input: ChannelDeleteInput): Promise<ChannelSendResult> {
    return this.sendMessage.execute({
      accountId: input.accountId,
      deviceId: input.deviceId,
      recipient: recipientOf(input.to),
      message: { type: "revoke", targetMessageId: input.messageId },
      idempotencyKey: input.idempotencyKey,
      source: input.source,
      allowedRecipients: input.allowedRecipients,
      allowMediaUrls: false,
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
    const sent = await this.messageStatus.find(accountId, messageId, [
      deviceId,
    ]);
    const status = sent.toJSON();
    return {
      messageId: sent.id,
      // The message is in the chat from the send on, with the same id. A
      // reaction or a delete for everyone is none.
      storedMessageId: isCarrier(sent.type) ? null : sent.id,
      chatId: sent.chatId,
      status: sent.status,
      failureReason: status.failureReason,
      error: null,
      createdAt: status.createdAt,
      updatedAt: status.updatedAt,
    };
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

  /** The photo of the person or the group, when its privacy lets this number
   *  see it. The connector spaces the lookups out, so a number does not look
   *  like a robot. */
  async fetchAvatar(target: AvatarTarget): Promise<ChannelMedia | null> {
    if (!target.jid) return null;
    const photo = await this.gateway.fetchAvatar(target.deviceId, target.jid);
    return photo
      ? {
          body: Readable.from([photo.data]),
          mimeType: photo.mimeType,
          fileName: null,
        }
      : null;
  }

  /** The receipts of what Pingo read. A session that is not connected sends
   *  none: they are a courtesy, and the read is already saved. */
  async sendReadReceipt(target: ReadReceiptTarget): Promise<void> {
    if (!target.jid || !this.gateway.isEnabled()) return;
    try {
      await this.gateway.sendReadReceipts(
        target.deviceId,
        target.jid,
        target.messages,
      );
    } catch (error) {
      if (
        error instanceof AppError &&
        error.code === ErrorCodes.DEVICE_OFFLINE
      ) {
        return;
      }
      throw error;
    }
  }
}
