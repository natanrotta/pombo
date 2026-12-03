import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type {
  DownloadedMedia,
  IWhatsAppGateway,
} from "@modules/devices/domain/provider/whatsapp-gateway.interface";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { GoneError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/** Fetches a message's file from WhatsApp. Pingo stores only its description, so
 *  the session must be connected. */
@injectable()
export class DownloadMediaUseCase {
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
    messageId: string,
  ): Promise<DownloadedMedia> {
    const device = await this.devicesRepository.findById(accountId, deviceId);
    const message = device
      ? await this.conversations.findMessage(accountId, device.id, messageId)
      : null;
    if (!device || !message) {
      throw new NotFoundError(
        "Message not found",
        undefined,
        ErrorCodes.MESSAGE_NOT_FOUND,
      );
    }
    if (!message.hasMedia) {
      throw new GoneError(
        "The message has no media",
        undefined,
        ErrorCodes.MEDIA_UNAVAILABLE,
      );
    }
    return this.gateway.downloadMedia(device.id, message.id);
  }
}
