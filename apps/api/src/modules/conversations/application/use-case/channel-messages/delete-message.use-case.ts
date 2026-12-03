import { inject, injectable } from "tsyringe";
import type { ApiTokenRecipientRule, MessageSource } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import { assertKnownChat } from "@modules/conversations/application/service/known-recipient";
import { messageNotDeletable } from "@modules/conversations/domain/entity/chat-message.entity";
import type { ChannelSendResult } from "@modules/conversations/domain/provider/channel.interface";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import { isAllowedRecipient } from "@modules/conversations/domain/value-object/allowed-recipients";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { BadRequestError, ForbiddenError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { channelDevice } from "./channel-device";

export type DeleteScope = "me" | "everyone";

export interface DeleteMessageInput {
  accountId: string;
  deviceId: string;
  messageId: string;
  scope: DeleteScope;
  /** A token limited to some people deletes only in their chats. */
  allowedRecipients?: string[] | undefined;
  /** `known`: deletes for everyone only where the person already wrote (a
   *  token's rule; the dashboard passes `anyone`). "For me" is only Pingo's. */
  recipientRule: ApiTokenRecipientRule;
  /** Who asks for a delete for everyone, which is queued like a send. */
  source: MessageSource;
  /** Of the delete for everyone: a retry with the same key follows the first
   *  one, and a new key may try again after a failure. */
  idempotencyKey: string;
}

const notFound = (): NotFoundError =>
  new NotFoundError(
    "Message not found",
    undefined,
    ErrorCodes.MESSAGE_NOT_FOUND,
  );

/**
 * Deletes a message of a chat. "For me" (D9) works in every channel and only
 * in Pingo: the message keeps its place without its content or its file.
 * "For everyone" is the channel's, where it has it (`deleteForEveryone`), only
 * of one of our messages, and goes through its queue: it answers with the
 * send to follow (null for "me"). Deleting for me twice is not an error. For
 * everyone, a message already gone is `MESSAGE_NOT_DELETABLE`; two asked at
 * once both queue, and the connector sends only the first.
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
    input: DeleteMessageInput,
    now = new Date(),
  ): Promise<ChannelSendResult | null> {
    const { accountId, messageId, scope } = input;
    const allowedRecipients = input.allowedRecipients ?? [];
    const device = await channelDevice(this.devices, accountId, input.deviceId);
    const capabilities = this.channels.capabilities(device.type);
    if (scope === "everyone" && !capabilities.deleteForEveryone) {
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
    const chat =
      allowedRecipients.length > 0 || scope === "everyone"
        ? await this.conversations.findChatById(
            accountId,
            device.id,
            message.chatId,
          )
        : null;
    if (
      allowedRecipients.length > 0 &&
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

    if (scope === "everyone") {
      assertKnownChat(input.recipientRule, chat);
      const to = capabilities.chatKey === "jid" ? chat?.jid : chat?.id;
      if (!to) throw notFound();
      // Checked again where it is queued; here, so that no channel is asked.
      if (!message.canBeDeletedForEveryone(now)) throw messageNotDeletable();
      return this.channels.deleteForEveryone(device.type, {
        accountId,
        deviceId: device.id,
        to,
        messageId,
        idempotencyKey: input.idempotencyKey,
        source: input.source,
        allowedRecipients,
      });
    }

    const result = await this.conversations.deleteForMe(
      accountId,
      device.id,
      messageId,
      now,
    );
    if (result === "missing") throw notFound();
    return null;
  }
}
