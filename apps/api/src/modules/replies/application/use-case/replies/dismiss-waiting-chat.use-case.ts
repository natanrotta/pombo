import { inject, injectable } from "tsyringe";
import { CHANNEL_CAPABILITIES } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import { isAllowedRecipient } from "@modules/conversations/domain/value-object/allowed-recipients";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { DismissWaitingChatDTO } from "@modules/replies/application/dto/waiting-chats.dto";
import type { IRepliesRepository } from "@modules/replies/domain/repository/replies-repository.interface";
import { ForbiddenError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/** The chat needs no answer, so it stops waiting. WhatsApp sees nothing. */
@injectable()
export class DismissWaitingChatUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.RepliesRepository)
    private readonly replies: IRepliesRepository,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
  ) {}

  /** Returns how many messages stopped waiting. */
  async execute(
    accountId: string,
    deviceId: string,
    { chatJid, lastMessageId }: DismissWaitingChatDTO,
    /** Hiding a chat from whoever answers it is also an action on it. */
    allowedRecipients: string[],
  ): Promise<{ dismissed: number }> {
    const device = await this.devicesRepository.findAny(accountId, deviceId);
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }
    const chat = await (CHANNEL_CAPABILITIES[device.type].chatKey === "jid"
      ? this.conversations.findChat(accountId, device.id, chatJid)
      : this.conversations.findChatById(accountId, device.id, chatJid));
    if (!chat) {
      throw new NotFoundError(
        "Chat not found",
        undefined,
        ErrorCodes.CHAT_NOT_FOUND,
      );
    }
    if (
      !isAllowedRecipient(allowedRecipients, [chat.jid ?? chat.id, chat.phone])
    ) {
      throw new ForbiddenError(
        "This token may not act on this chat",
        undefined,
        ErrorCodes.RECIPIENT_NOT_ALLOWED,
      );
    }
    const message = await this.conversations.findMessage(
      accountId,
      device.id,
      lastMessageId,
    );
    if (message?.chatId !== chat.id) {
      throw new NotFoundError(
        "Message not found",
        undefined,
        ErrorCodes.MESSAGE_NOT_FOUND,
      );
    }
    const since = device.waitingSince;
    if (!since) return { dismissed: 0 };
    return {
      dismissed: await this.replies.dismiss(device.id, chat.id, message.id, {
        type: device.type,
        since,
        now: new Date(),
      }),
    };
  }
}
