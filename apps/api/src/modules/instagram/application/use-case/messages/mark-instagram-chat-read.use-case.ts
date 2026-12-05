import { inject, injectable } from "tsyringe";
import type { MarkChatReadResponseDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { announceReadReceipt } from "@modules/conversations/application/service/announce-read-receipt";
import { SendChatReadReceiptUseCase } from "@modules/conversations/application/use-case/conversations/send-chat-read-receipt.use-case";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import { isAllowedRecipient } from "@modules/conversations/domain/value-object/allowed-recipients";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import type { IInstagramInboxRepository } from "@modules/instagram/domain/repository/instagram-inbox-repository.interface";
import { ForbiddenError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

/** Marks a chat as read in Pingo, whatever Instagram answers. The "Visto" of
 *  the person goes after, in the background (`announceReadReceipt`). */
@injectable()
export class MarkInstagramChatReadUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramApiService)
    private readonly instagram: InstagramApiService,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
    @inject(DI_TOKENS.InstagramInboxRepository)
    private readonly inbox: IInstagramInboxRepository,
    @inject(SendChatReadReceiptUseCase)
    private readonly receipts: Pick<SendChatReadReceiptUseCase, "execute">,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
    chatId: string,
    /** It reaches the other person, so a token's limits apply to it. */
    allowedRecipients: string[] = [],
  ): Promise<MarkChatReadResponseDTO> {
    // Only the tenant's device: no call to Instagram.
    await this.instagram.credentials(accountId, deviceId);
    const chat = await this.conversations.findChatById(
      accountId,
      deviceId,
      chatId,
    );
    if (!chat) {
      throw new NotFoundError(
        "Chat not found",
        undefined,
        ErrorCodes.CHAT_NOT_FOUND,
      );
    }
    if (!isAllowedRecipient(allowedRecipients, [chat.id])) {
      throw new ForbiddenError(
        "This token may not act on this chat",
        undefined,
        ErrorCodes.RECIPIENT_NOT_ALLOWED,
      );
    }
    const now = new Date();
    const read = await this.inbox.markRead(deviceId, chat.id, now);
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
