import { inject, injectable } from "tsyringe";
import type { ApiTokenRecipientRule, MessageSource } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { ChannelSendResult } from "@modules/conversations/domain/provider/channel.interface";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { SendChannelMessageUseCase } from "./send-channel-message.use-case";

export interface ReactToMessageInput {
  accountId: string;
  deviceId: string;
  /** A message of the chat, as the chat has it. */
  messageId: string;
  /** `""` takes the reaction back. */
  emoji: string;
  idempotencyKey: string;
  source: MessageSource;
  allowedRecipients: string[];
  recipientRule: ApiTokenRecipientRule;
}

/** Reacts to a message, in its own chat. A channel that cannot react refuses
 *  it (`CHANNEL_NOT_SUPPORTED`). */
@injectable()
export class ReactToMessageUseCase {
  constructor(
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
    @inject(SendChannelMessageUseCase)
    private readonly send: SendChannelMessageUseCase,
  ) {}

  async execute(input: ReactToMessageInput): Promise<ChannelSendResult> {
    const { accountId, deviceId, messageId } = input;
    // Read with the device the caller asked for: a message of another device,
    // or of another account, is not found.
    const target = await this.conversations.findMessage(
      accountId,
      deviceId,
      messageId,
    );
    if (!target) {
      throw new NotFoundError(
        "Message not found",
        undefined,
        ErrorCodes.MESSAGE_NOT_FOUND,
      );
    }
    return this.send.execute({
      accountId,
      deviceId,
      to: { chatId: target.chatId },
      message: {
        type: "reaction",
        emoji: input.emoji,
        targetMessageId: messageId,
      },
      idempotencyKey: input.idempotencyKey,
      source: input.source,
      allowedRecipients: input.allowedRecipients,
      recipientRule: input.recipientRule,
      // A reaction carries no file.
      allowMediaUrls: false,
    });
  }
}
