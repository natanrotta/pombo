import { inject, injectable } from "tsyringe";
import type { MarkChatReadResponseDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { IWhatsAppGateway } from "@modules/devices/domain/provider/whatsapp-gateway.interface";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { isAllowedRecipient } from "@modules/conversations/domain/value-object/allowed-recipients";
import { ForbiddenError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/** Sends the read receipts of a conversation: the other side sees the ticks. */
@injectable()
export class MarkChatReadUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
    @inject(DI_TOKENS.WhatsAppGateway)
    private readonly gateway: IWhatsAppGateway,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
    chatJid: string,
    /** Receipts reach the other person, so a token's limits apply to them. */
    allowedRecipients: string[] = [],
  ): Promise<MarkChatReadResponseDTO> {
    const device = await this.devicesRepository.findById(accountId, deviceId);
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }
    const chat = await this.conversations.findChat(
      accountId,
      device.id,
      chatJid,
    );
    if (!chat?.jid) {
      throw new NotFoundError(
        "Chat not found",
        undefined,
        ErrorCodes.CHAT_NOT_FOUND,
      );
    }
    if (!isAllowedRecipient(allowedRecipients, [chat.jid, chat.phone])) {
      throw new ForbiddenError(
        "This token may not act on this chat",
        undefined,
        ErrorCodes.RECIPIENT_NOT_ALLOWED,
      );
    }
    return { read: await this.gateway.markRead(device.id, chat.jid) };
  }
}
