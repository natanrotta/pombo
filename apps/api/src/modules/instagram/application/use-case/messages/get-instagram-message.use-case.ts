import { inject, injectable } from "tsyringe";
import type { InstagramMessageStatusDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IInstagramOutboxRepository } from "@modules/instagram/domain/repository/instagram-outbox-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/** The state of a message, or a reaction, that was sent through Pingo. */
@injectable()
export class GetInstagramMessageUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramOutboxRepository)
    private readonly outbox: IInstagramOutboxRepository,
  ) {}

  /** `canUse` hides the devices that a token does not reach. */
  async execute(
    accountId: string,
    id: string,
    canUse: (deviceId: string) => boolean = () => true,
  ): Promise<InstagramMessageStatusDTO> {
    const message = await this.outbox.findById(accountId, id);
    if (!message || !canUse(message.deviceId)) {
      throw new NotFoundError(
        "Message not found",
        undefined,
        ErrorCodes.MESSAGE_NOT_FOUND,
      );
    }
    return {
      messageId: message.id,
      chatId: message.chatId,
      isReaction: message.isReaction,
      status: message.status,
      error: message.error,
      createdAt: message.createdAt.toISOString(),
      updatedAt: message.updatedAt.toISOString(),
    };
  }
}
