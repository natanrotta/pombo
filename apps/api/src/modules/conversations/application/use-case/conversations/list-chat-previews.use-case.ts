import { inject, injectable } from "tsyringe";
import type { ChatPreviewDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { ListChatsDTO } from "@modules/conversations/application/dto/conversation.dto";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/** The conversations of a device, each with its last message. Only for the
 *  dashboard: an agent asks for the messages of the chat it needs. */
@injectable()
export class ListChatPreviewsUseCase {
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
  ): Promise<ChatPreviewDTO[]> {
    const device = await this.devicesRepository.findById(accountId, deviceId);
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }
    const chats = (await this.conversations.listChats(device.id, input)).map(
      (chat) => chat.toJSON(),
    );
    const messages = await this.conversations.findLastMessages(
      device.id,
      chats.map(({ jid }) => jid),
    );
    const lastOf = new Map(
      messages.map((message) => [message.chatJid, message.toPreview()]),
    );
    return chats.map((chat) => ({
      ...chat,
      lastMessage: lastOf.get(chat.jid) ?? null,
    }));
  }
}
