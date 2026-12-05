import { inject, injectable } from "tsyringe";
import type { MarkChatReadResponseDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { announceReadReceipt } from "@modules/conversations/application/service/announce-read-receipt";
import { SendChatReadReceiptUseCase } from "@modules/conversations/application/use-case/conversations/send-chat-read-receipt.use-case";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { isAllowedRecipient } from "@modules/conversations/domain/value-object/allowed-recipients";
import { ForbiddenError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

/**
 * Marks an unofficial chat as read. Pingo's database is the truth: every
 * unread message of the chat is read here first, whether the session is online
 * or not. The receipts (the other side's ticks) go after, in the background
 * (`announceReadReceipt`), and never undo the read.
 */
@injectable()
export class MarkChatReadUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
    @inject(SendChatReadReceiptUseCase)
    private readonly receipts: Pick<SendChatReadReceiptUseCase, "execute">,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
    chatJid: string,
    /** Receipts reach the other person, so a token's limits apply to them. */
    allowedRecipients: string[] = [],
  ): Promise<MarkChatReadResponseDTO> {
    const device = await this.devicesRepository.findById(accountId, deviceId);
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }
    const chat = await this.conversations.findChat(
      accountId,
      device.id,
      chatJid,
    );
    if (!chat?.jid) {
      throw new NotFoundError(
        "Chat not found",
        undefined,
        ErrorCodes.CHAT_NOT_FOUND,
      );
    }
    if (!isAllowedRecipient(allowedRecipients, [chat.jid, chat.phone])) {
      throw new ForbiddenError(
        "This token may not act on this chat",
        undefined,
        ErrorCodes.RECIPIENT_NOT_ALLOWED,
      );
    }
    const now = new Date();
    const read = await this.conversations.markChatRead(
      accountId,
      device.id,
      chat.id,
      now,
    );
    if (read > 0) {
      // After the commit: a receipt that fails never fails the read.
      announceReadReceipt(this.receipts, this.logger, {
        chatId: chat.id,
        readAt: now.toISOString(),
      });
    }
    return { read };
  }
}
