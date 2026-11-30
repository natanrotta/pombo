import { inject, injectable } from "tsyringe";
import type { ReviewMessageDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { IOutboxRepository } from "@modules/messaging/domain/repository/outbox-repository.interface";
import { describeRecipient } from "./send-message.use-case";

const MAX_MESSAGES = 100;

/** The sends that need a person: held, uncertain or failed. */
@injectable()
export class ListReviewMessagesUseCase {
  constructor(
    @inject(DI_TOKENS.OutboxRepository)
    private readonly outbox: IOutboxRepository,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
  ) {}

  async execute(accountId: string): Promise<ReviewMessageDTO[]> {
    const messages = await this.outbox.listForReview(accountId, MAX_MESSAGES);
    return Promise.all(
      messages.map(async (message) => {
        const chat = await this.conversations.findChat(
          message.deviceId,
          message.toJid,
        );
        return message.toReview(describeRecipient(message.toJid, chat));
      }),
    );
  }
}
