import { inject, injectable } from "tsyringe";
import type { OfficialMessageStatusDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IOfficialOutboxRepository } from "@modules/whatsapp-official/domain/repository/official-outbox-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

@injectable()
export class GetOfficialMessageUseCase {
  constructor(
    @inject(DI_TOKENS.OfficialOutboxRepository)
    private readonly outbox: IOfficialOutboxRepository,
  ) {}

  /** `canUse` hides the devices that a token does not reach. */
  async execute(
    accountId: string,
    id: string,
    canUse: (deviceId: string) => boolean = () => true,
  ): Promise<OfficialMessageStatusDTO> {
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
      status: message.status,
      error: message.error,
      createdAt: message.createdAt.toISOString(),
      updatedAt: message.updatedAt.toISOString(),
    };
  }
}
