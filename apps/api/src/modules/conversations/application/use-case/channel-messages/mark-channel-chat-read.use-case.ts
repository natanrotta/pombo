import { inject, injectable } from "tsyringe";
import type { MarkChatReadResponseDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import { chatKeyOf } from "@modules/conversations/application/service/chat-target";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { channelDevice } from "./channel-device";

/** Sends the read receipts of a chat, through the device's channel. The other
 *  side sees the ticks, so the token's limits apply. */
@injectable()
export class MarkChannelChatReadUseCase {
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
    deviceId: string,
    to: { chatId: string } | { chatJid: string } | { key: string },
    allowedRecipients: string[] = [],
  ): Promise<MarkChatReadResponseDTO> {
    const device = await channelDevice(this.devices, accountId, deviceId);
    if (!this.channels.capabilities(device.type).markRead) {
      throw new BadRequestError(
        `A ${device.type} device cannot mark a chat as read`,
        undefined,
        ErrorCodes.CHANNEL_NOT_SUPPORTED,
      );
    }
    const key = await chatKeyOf(this.channels, this.conversations, device, to);
    return this.channels
      .for(device.type)
      .markRead(accountId, device.id, key, allowedRecipients);
  }
}
