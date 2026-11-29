import { inject, injectable } from "tsyringe";
import type { ChatDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { ListChatsDTO } from "@modules/conversations/application/dto/conversation.dto";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/** The conversations of a device, most recent first. */
@injectable()
export class ListChatsUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
    input: ListChatsDTO,
  ): Promise<ChatDTO[]> {
    const device = await this.devicesRepository.findById(accountId, deviceId);
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }
    const chats = await this.conversations.listChats(device.id, input);
    return chats.map((chat) => chat.toJSON());
  }
}
