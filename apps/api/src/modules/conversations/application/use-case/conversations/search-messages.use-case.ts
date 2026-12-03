import { inject, injectable } from "tsyringe";
import type { ChatMessageDTO, DeviceType } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type {
  SearchMessagesDTO,
  SearchOfficialMessagesDTO,
} from "@modules/conversations/application/dto/conversation.dto";
import type { Chat } from "@modules/conversations/domain/entity/chat.entity";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import { toPrefixQuery } from "@modules/conversations/domain/value-object/search-terms";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/**
 * Finds the messages with every word searched (each also as the start of a
 * longer one: "orc" finds "orçamento"), in the whole history, newest first,
 * through the index of their words. As in `ListChatsUseCase`, the caller says
 * which type of device it is for.
 */
@injectable()
export class SearchMessagesUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
    { query, limit, ...target }: SearchMessagesDTO | SearchOfficialMessagesDTO,
    type: DeviceType = "WHATSAPP",
  ): Promise<ChatMessageDTO[]> {
    const device = await this.devicesRepository.findOfType(
      accountId,
      deviceId,
      type,
    );
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }

    const { chatId, chatJid }: { chatId?: string; chatJid?: string } = target;
    let chat: Chat | null = null;
    if (chatId !== undefined) {
      chat = await this.conversations.findChatById(
        accountId,
        device.id,
        chatId,
      );
      if (!chat) return [];
    } else if (chatJid !== undefined) {
      chat = await this.conversations.findChat(accountId, device.id, chatJid);
      if (!chat) return [];
    }

    const words = toPrefixQuery(query);
    if (words === null) return [];
    const found = await this.conversations.searchMessages(accountId, {
      deviceIds: [device.id],
      chatId: chat?.id,
      query: words,
      limit,
    });
    return found.map((message) => message.toJSON());
  }
}
