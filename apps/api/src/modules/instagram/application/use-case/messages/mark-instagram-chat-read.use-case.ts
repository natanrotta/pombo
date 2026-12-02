import { inject, injectable } from "tsyringe";
import type { MarkChatReadResponseDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import { isAllowedRecipient } from "@modules/conversations/domain/value-object/allowed-recipients";
import { hasWindow } from "@modules/conversations/domain/value-object/service-window";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import type { IInstagramGraphApi } from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import type { IInstagramInboxRepository } from "@modules/instagram/domain/repository/instagram-inbox-repository.interface";
import { ForbiddenError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

/** Marks a chat as read. Inside the 24 h window, the person sees it too. */
@injectable()
export class MarkInstagramChatReadUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramApiService)
    private readonly instagram: InstagramApiService,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
    @inject(DI_TOKENS.InstagramInboxRepository)
    private readonly inbox: IInstagramInboxRepository,
    @inject(DI_TOKENS.InstagramGraphApi)
    private readonly graph: IInstagramGraphApi,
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
    const credentials = await this.instagram.credentials(accountId, deviceId);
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
    const person = chat.igsid;
    if (read > 0 && person && hasWindow(chat.windowClosesAt, now)) {
      await this.instagram
        .call(credentials, (access) => this.graph.markSeen(access, person))
        // Only a courtesy: the chat is read here either way.
        .catch((error: unknown) => {
          this.logger.warn(
            {
              deviceId,
              error: error instanceof Error ? error.name : "unknown",
            },
            "Instagram did not take a read receipt",
          );
        });
    }
    return { read };
  }
}
