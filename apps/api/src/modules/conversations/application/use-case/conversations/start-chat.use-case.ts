import { inject, injectable } from "tsyringe";
import type { ChatPreviewDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { StartChatDTO } from "@modules/conversations/application/dto/conversation.dto";
import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/**
 * "Nova conversa": the chat of a number on a device of the account, as the
 * inbox lists it. The device's channel finds or creates it (with its contact)
 * and brings back one that was deleted; a channel where a number starts nothing
 * (Instagram) is refused (`CHANNEL_NOT_SUPPORTED`). Nothing is sent: an
 * official chat whose window is closed says so (`windowClosesAt`), and its
 * first send must be a template (`WINDOW_CLOSED` otherwise).
 */
@injectable()
export class StartChatUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devices: IDevicesRepository,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
    @inject(ChannelRegistry)
    private readonly channels: ChannelRegistry,
  ) {}

  async execute(
    accountId: string,
    { deviceId, phone }: StartChatDTO,
  ): Promise<ChatPreviewDTO> {
    const device = await this.devices.findAny(accountId, deviceId);
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }
    const { chatId } = await this.channels.startChat(device.type, {
      accountId,
      deviceId: device.id,
      phone,
    });
    const [chat] = await this.conversations.findChatPreviews(accountId, [
      chatId,
    ]);
    if (!chat) {
      throw new NotFoundError(
        "Chat not found",
        undefined,
        ErrorCodes.CHAT_NOT_FOUND,
      );
    }
    return chat.toJSON();
  }
}
