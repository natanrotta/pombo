import { inject, injectable } from "tsyringe";
import type { ApiTokenRecipientRule, MessageSource } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import { assertKnownChat } from "@modules/conversations/application/service/known-recipient";
import type { ChannelSendResult } from "@modules/conversations/domain/provider/channel.interface";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { channelDevice } from "./channel-device";

export interface ResendMessageInput {
  accountId: string;
  deviceId: string;
  /** The message that failed, as the chat has it. */
  messageId: string;
  /** Of the new send. The key of the one that failed would only answer with
   *  its failure again. */
  idempotencyKey: string;
  source: MessageSource;
  /** A token limited to some people sends again only in their chats. */
  allowedRecipients?: string[] | undefined;
  /** `known`: only where the person already wrote (a token's rule; the
   *  dashboard passes `anyone`). */
  recipientRule: ApiTokenRecipientRule;
  /** Who asks from the dashboard, for the audit. */
  userId?: string | undefined;
}

/**
 * Sends a message that failed again, on any channel: a new message with what
 * the old one sent, to the same chat. Nothing sends a failed message again by
 * itself, because nobody can always tell whether it arrived: a person, or an
 * agent, decides. The old message stays in the chat as it is. The channel
 * checks that it failed and applies every rule of a send again.
 */
@injectable()
export class ResendMessageUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devices: IDevicesRepository,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
    @inject(ChannelRegistry)
    private readonly channels: ChannelRegistry,
  ) {}

  async execute(input: ResendMessageInput): Promise<ChannelSendResult> {
    const { accountId, messageId } = input;
    const device = await channelDevice(this.devices, accountId, input.deviceId);
    const message = await this.conversations.findMessage(
      accountId,
      device.id,
      messageId,
    );
    if (!message?.fromMe) {
      throw new NotFoundError(
        "Message not found",
        undefined,
        ErrorCodes.MESSAGE_NOT_FOUND,
      );
    }
    if (input.recipientRule !== "anyone") {
      const chat = await this.conversations.findChatById(
        accountId,
        device.id,
        message.chatId,
      );
      assertKnownChat(input.recipientRule, chat);
    }
    return this.channels.resend(device.type, {
      accountId,
      deviceId: device.id,
      messageId,
      idempotencyKey: input.idempotencyKey,
      source: input.source,
      allowedRecipients: input.allowedRecipients ?? [],
      ...(input.userId !== undefined && { userId: input.userId }),
    });
  }
}
