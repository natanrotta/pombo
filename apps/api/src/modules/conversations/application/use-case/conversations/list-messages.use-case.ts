import { inject, injectable } from "tsyringe";
import type { ChatMessagesPageDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { ListMessagesDTO } from "@modules/conversations/application/dto/conversation.dto";
import type { ChatMessage } from "@modules/conversations/domain/entity/chat-message.entity";
import type {
  IConversationsRepository,
  ListMessagesFilter,
  MessagePosition,
} from "@modules/conversations/domain/repository/conversations-repository.interface";
import {
  decodeCursor,
  encodeCursor,
} from "@modules/conversations/domain/value-object/page-cursor";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { BadRequestError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

const position = (cursor: string): MessagePosition => {
  const { at, id } = decodeCursor(cursor);
  return { sentAt: at, id };
};

const cursorOf = (message: ChatMessage | undefined): string | null =>
  message ? encodeCursor({ at: message.sentAt, id: message.id }) : null;

/** One page of a conversation, newest first: the newest messages, the ones
 *  before or after a position, or the ones around a message (a search hit). */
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
    { before, after, around, limit, ...target }: ListMessagesDTO,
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
        ? await this.conversations.findChatById(
            accountId,
            device.id,
            target.chatId,
          )
        : await this.conversations.findChat(
            accountId,
            device.id,
            target.chatJid,
          );
    if (!chat) {
      throw new NotFoundError(
        "Chat not found",
        undefined,
        ErrorCodes.CHAT_NOT_FOUND,
      );
    }

    const asked = [before, after, around].filter((value) => value);
    if (asked.length > 1) {
      throw new BadRequestError(
        "Ask for one of before, after and around",
        undefined,
        ErrorCodes.BAD_REQUEST,
      );
    }
    const list = (filter: Omit<ListMessagesFilter, "chatId">) =>
      this.conversations.listMessages(accountId, device.id, {
        chatId: chat.id,
        ...filter,
      });

    let page: ChatMessage[];
    let nextBefore: string | null;
    let nextAfter: string | null;
    // Each read asks one more than it keeps: that one tells there are more.
    if (around !== undefined) {
      const target = await this.conversations.findMessage(
        accountId,
        device.id,
        around,
      );
      if (target?.chatId !== chat.id) {
        throw new NotFoundError(
          "Message not found",
          undefined,
          ErrorCodes.MESSAGE_NOT_FOUND,
        );
      }
      const at = { sentAt: target.sentAt, id: target.id };
      const newerCount = Math.floor((limit - 1) / 2);
      const olderCount = limit - 1 - newerCount;
      const [newer, older] = await Promise.all([
        list({ after: at, limit: newerCount + 1 }),
        list({ before: at, limit: olderCount + 1 }),
      ]);
      // `newer` is newest first: the one too many is its first.
      const newerPage = newer.length > newerCount ? newer.slice(1) : newer;
      const olderPage = older.slice(0, olderCount);
      page = [...newerPage, target, ...olderPage];
      nextAfter = newer.length > newerCount ? cursorOf(page[0]) : null;
      nextBefore = older.length > olderCount ? cursorOf(page.at(-1)) : null;
    } else if (after !== undefined) {
      const found = await list({ after: position(after), limit: limit + 1 });
      page = found.length > limit ? found.slice(1) : found;
      nextAfter = found.length > limit ? cursorOf(page[0]) : null;
      // The position asked after is older than all of these.
      nextBefore = cursorOf(page.at(-1));
    } else {
      const found = await list({
        before: before === undefined ? undefined : position(before),
        limit: limit + 1,
      });
      page = found.slice(0, limit);
      nextBefore = found.length > limit ? cursorOf(page.at(-1)) : null;
      // Without a position these are the newest.
      nextAfter = before === undefined ? null : cursorOf(page[0]);
    }
    return {
      messages: page.map((message) => message.toJSON()),
      nextBefore,
      nextAfter,
      windowClosesAt: chat.windowClosesAt?.toISOString() ?? null,
      serverTime: new Date().toISOString(),
    };
  }
}
