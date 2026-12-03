import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { IWhatsAppGateway } from "@modules/devices/domain/provider/whatsapp-gateway.interface";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { IOutboxRepository } from "@modules/messaging/domain/repository/outbox-repository.interface";
import { buildUserJid } from "@modules/messaging/domain/value-object/wa-jid";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

export interface StartWhatsAppChatInput {
  accountId: string;
  deviceId: string;
  /** E.164 digits. */
  phone: string;
}

/**
 * "Nova conversa" on a QR code device: the person's chat, by the number, as a
 * send to it would name it (`SendMessageUseCase.resolve`). A number with a chat
 * opens that one; otherwise a connected session asks WhatsApp who it is (a
 * number not on WhatsApp is refused), and an offline one names it by the phone,
 * as the connector will when it sends. Only the dashboard starts a chat, so no
 * token's limits apply.
 */
@injectable()
export class StartWhatsAppChatUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devices: IDevicesRepository,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
    @inject(DI_TOKENS.OutboxRepository)
    private readonly outbox: IOutboxRepository,
    @inject(DI_TOKENS.WhatsAppGateway)
    private readonly gateway: IWhatsAppGateway,
  ) {}

  async execute({
    accountId,
    deviceId,
    phone,
  }: StartWhatsAppChatInput): Promise<{ chatId: string }> {
    const device = await this.devices.findById(accountId, deviceId);
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }
    const recipient = await this.resolve(accountId, device, phone);
    const chatId = await this.outbox.openChat({
      deviceId: device.id,
      jid: recipient.jid,
      phone: recipient.phone,
    });
    if (!chatId) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }
    return { chatId };
  }

  private async resolve(
    accountId: string,
    device: { id: string; isConnected: boolean },
    phone: string,
  ): Promise<{ jid: string; phone: string | null }> {
    const known = await this.conversations.findChatByPhone(
      accountId,
      device.id,
      phone,
    );
    if (known?.jid) return { jid: known.jid, phone: known.phone ?? phone };
    if (!device.isConnected || !this.gateway.isEnabled()) {
      return { jid: buildUserJid(phone), phone };
    }
    const found = await this.gateway.resolveRecipient(device.id, phone);
    if (!found) {
      throw new NotFoundError(
        "This number is not on WhatsApp",
        undefined,
        ErrorCodes.NUMBER_NOT_ON_WHATSAPP,
      );
    }
    return { jid: found.jid, phone: found.phone ?? phone };
  }
}
