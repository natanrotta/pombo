import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import { isAllowedRecipient } from "@modules/conversations/domain/value-object/allowed-recipients";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { BadRequestError, ForbiddenError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { channelDevice } from "./channel-device";

export type DeleteScope = "me" | "everyone";

const notFound = (): NotFoundError =>
  new NotFoundError(
    "Message not found",
    undefined,
    ErrorCodes.MESSAGE_NOT_FOUND,
  );

/**
 * Deletes a message of a chat. "For me" (D9) works in every channel and only
 * in Pingo: the message keeps its place without its content or its file.
 * "For everyone" is the channel's, where it has it (`deleteForEveryone`).
 * Deleting twice is not an error.
 */
@injectable()
export class DeleteMessageUseCase {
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
    messageId: string,
    scope: DeleteScope,
    /** A token limited to some people deletes only in their chats. */
    allowedRecipients: string[] = [],
    now = new Date(),
  ): Promise<void> {
    const device = await channelDevice(this.devices, accountId, deviceId);
    if (
      scope === "everyone" &&
      !this.channels.capabilities(device.type).deleteForEveryone
    ) {
      throw new BadRequestError(
        `A ${device.type} device cannot delete a message for everyone`,
        undefined,
        ErrorCodes.CHANNEL_NOT_SUPPORTED,
      );
    }
    const message = await this.conversations.findMessage(
      accountId,
      device.id,
      messageId,
    );
    if (!message) throw notFound();
    if (allowedRecipients.length > 0) {
      const chat = await this.conversations.findChatById(
        accountId,
        device.id,
        message.chatId,
      );
      if (
        !isAllowedRecipient(allowedRecipients, [
          chat?.id ?? null,
          chat?.jid ?? null,
          chat?.phone ?? null,
        ])
      ) {
        throw new ForbiddenError(
          "This token may not act on this chat",
          undefined,
          ErrorCodes.RECIPIENT_NOT_ALLOWED,
        );
      }
    }
    // Only "for me" reaches here today: no channel deletes for everyone yet.
    const result = await this.conversations.deleteForMe(
      accountId,
      device.id,
      messageId,
      now,
    );
    if (result === "missing") throw notFound();
  }
}
