import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/**
 * "Apagar conversa", in Pingo only: the chat leaves the inbox, its search and
 * its counts; its messages and its contact stay, and the person is told
 * nothing. A new message, in or out, brings it back with its history. Deleting
 * it again changes nothing.
 */
@injectable()
export class DeleteChatUseCase {
  constructor(
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
  ) {}

  async execute(
    accountId: string,
    chatId: string,
    now = new Date(),
  ): Promise<void> {
    if (await this.conversations.deleteChat(accountId, chatId, now)) return;
    throw new NotFoundError(
      "Chat not found",
      undefined,
      ErrorCodes.CHAT_NOT_FOUND,
    );
  }
}
