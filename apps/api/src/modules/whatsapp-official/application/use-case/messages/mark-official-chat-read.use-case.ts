import { inject, injectable } from "tsyringe";
import type { MarkChatReadResponseDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import { isAllowedRecipient } from "@modules/conversations/domain/value-object/allowed-recipients";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import type { IMetaCloudApi } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import type { IOfficialInboxRepository } from "@modules/whatsapp-official/domain/repository/official-inbox-repository.interface";
import { ForbiddenError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/** Marks a chat as read: the person sees the ticks. */
@injectable()
export class MarkOfficialChatReadUseCase {
  constructor(
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
    @inject(DI_TOKENS.OfficialInboxRepository)
    private readonly inbox: IOfficialInboxRepository,
    @inject(DI_TOKENS.MetaCloudApi)
    private readonly meta: IMetaCloudApi,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
    chatId: string,
    /** It reaches the other person, so a token's limits apply to it. */
    allowedRecipients: string[] = [],
  ): Promise<MarkChatReadResponseDTO> {
    const credentials = await this.official.credentials(accountId, deviceId);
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
    // Meta marks the ones before it too.
    const last = await this.inbox.findLastUnread(deviceId, chat.id);
    if (!last) return { read: 0 };
    await this.official.call(credentials, (token) =>
      this.meta.markRead(token, credentials.phoneNumberId, last.waMessageId),
    );
    return {
      read: await this.inbox.markRead(
        deviceId,
        chat.id,
        last.occurredAt,
        new Date(),
      ),
    };
  }
}
