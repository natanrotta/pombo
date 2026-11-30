import { inject, injectable } from "tsyringe";
import type { ChatMessagesPageDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { ListMessagesDTO } from "@modules/conversations/application/dto/conversation.dto";
import type {
  IConversationsRepository,
  MessagePosition,
} from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { BadRequestError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

const encode = ({ sentAt, id }: MessagePosition): string =>
  `${sentAt.getTime()}_${id}`;

const decode = (value: string): MessagePosition => {
  const [time, id] = value.split("_");
  const sentAt = new Date(Number(time));
  if (!time || !id || Number.isNaN(sentAt.getTime())) {
    throw new BadRequestError(
      "Invalid position",
      undefined,
      ErrorCodes.BAD_REQUEST,
    );
  }
  return { sentAt, id };
};

/** One page of a conversation, newest first. */
@injectable()
export class ListMessagesUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
    { before, limit, ...target }: ListMessagesDTO,
  ): Promise<ChatMessagesPageDTO> {
    const device = await this.devicesRepository.findAny(accountId, deviceId);
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }
    const chat =
      "chatId" in target
        ? await this.conversations.findChatById(device.id, target.chatId)
        : await this.conversations.findChat(device.id, target.chatJid);
    if (!chat) {
      throw new NotFoundError(
        "Chat not found",
        undefined,
        ErrorCodes.CHAT_NOT_FOUND,
      );
    }

    // One extra row tells whether there is another page.
    const found = await this.conversations.listMessages(device.id, {
      chatId: chat.id,
      before: before === undefined ? undefined : decode(before),
      limit: limit + 1,
    });
    const page = found.slice(0, limit);
    const last = page.at(-1);
    return {
      messages: page.map((message) => message.toJSON()),
      nextBefore: found.length > limit && last ? encode(last) : null,
      windowClosesAt: chat.windowClosesAt?.toISOString() ?? null,
      serverTime: new Date().toISOString(),
    };
  }
}
