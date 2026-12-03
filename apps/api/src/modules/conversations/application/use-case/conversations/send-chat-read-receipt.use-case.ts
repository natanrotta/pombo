import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { ReadReceiptWork } from "@modules/conversations/domain/value-object/read-receipt-queue";

/** More than a person reads at once; a receipt for the newest covers the rest
 *  on Meta's channels. */
export const READ_RECEIPT_LIMIT = 300;

/**
 * The job of `chat-read-receipt`: tells the person, through the chat's
 * channel, what Pingo already marked as read. The read is saved before; an
 * error here only makes the queue try again.
 */
@injectable()
export class SendChatReadReceiptUseCase {
  constructor(
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
    @inject(ChannelRegistry)
    private readonly channels: ChannelRegistry,
  ) {}

  async execute({ chatId, readAt }: ReadReceiptWork): Promise<void> {
    const target = await this.conversations.readReceiptTargetInternal(
      chatId,
      new Date(readAt),
      READ_RECEIPT_LIMIT,
    );
    // The chat went away, or what was read went with it.
    if (!target) return;
    const { deviceType, ...receipt } = target;
    const channel = this.channels.for(deviceType);
    if (!channel.sendReadReceipt) return;
    await channel.sendReadReceipt(receipt);
  }
}
