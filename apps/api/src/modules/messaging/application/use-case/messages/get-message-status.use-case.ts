import { inject, injectable } from "tsyringe";
import type { MessageStatusResponseDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { OutboxMessage } from "@modules/messaging/domain/entity/outbox-message.entity";
import type { IOutboxRepository } from "@modules/messaging/domain/repository/outbox-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/**
 * Where a message is. `202` never meant delivered: this is the real state, and
 * the webhook is only a shortcut to it.
 */
@injectable()
export class GetMessageStatusUseCase {
  constructor(
    @inject(DI_TOKENS.OutboxRepository)
    private readonly outbox: IOutboxRepository,
  ) {}

  /** `deviceIds` are the devices an API token is limited to; empty means all. */
  async execute(
    accountId: string,
    id: string,
    deviceIds: string[] = [],
  ): Promise<MessageStatusResponseDTO> {
    return (await this.find(accountId, id, deviceIds)).toJSON();
  }

  /** The send itself, for who also needs its chat. */
  async find(
    accountId: string,
    id: string,
    deviceIds: string[] = [],
  ): Promise<OutboxMessage> {
    const message = await this.outbox.findById(accountId, id);
    if (
      !message ||
      (deviceIds.length > 0 && !deviceIds.includes(message.deviceId))
    ) {
      throw new NotFoundError(
        "Message not found",
        undefined,
        ErrorCodes.MESSAGE_NOT_FOUND,
      );
    }
    return message;
  }
}
