import { inject, injectable } from "tsyringe";
import type { MarkChatReadResponseDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { announceReadReceipt } from "@modules/conversations/application/service/announce-read-receipt";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import { isAllowedRecipient } from "@modules/conversations/domain/value-object/allowed-recipients";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import type { IOfficialInboxRepository } from "@modules/whatsapp-official/domain/repository/official-inbox-repository.interface";
import { ForbiddenError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import type { IQueueProvider } from "@shared/provider/queue-provider.interface";

/**
 * Marks a chat as read. Pingo's database is the truth: the messages are read
 * here first, whatever Meta answers. The receipt (the person's blue ticks)
 * goes after, through `chat-read-receipt`, and never undoes the read.
 */
@injectable()
export class MarkOfficialChatReadUseCase {
  constructor(
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
    @inject(DI_TOKENS.OfficialInboxRepository)
    private readonly inbox: IOfficialInboxRepository,
    @inject(DI_TOKENS.QueueProvider)
    private readonly queues: IQueueProvider,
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
    // Only the tenant's device: no call to Meta.
    await this.official.credentials(accountId, deviceId);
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
    if (!isAllowedRecipient(allowedRecipients, [chat.id, chat.phone])) {
      throw new ForbiddenError(
        "This token may not act on this chat",
        undefined,
        ErrorCodes.RECIPIENT_NOT_ALLOWED,
      );
    }
    const last = await this.inbox.findLastUnread(deviceId, chat.id);
    if (!last) return { read: 0 };
    const now = new Date();
    const read = await this.inbox.markRead(
      deviceId,
      chat.id,
      last.occurredAt,
      now,
    );
    if (read > 0) {
      // After the commit: a queue that is down never fails the read.
      await announceReadReceipt(this.queues, this.logger, {
        chatId: chat.id,
        readAt: now.toISOString(),
      });
    }
    return { read };
  }
}
