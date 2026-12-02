import { inject, injectable } from "tsyringe";
import type { MessageSearchPageDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { SearchInboxMessagesDTO } from "@modules/conversations/application/dto/conversation.dto";
import { accountDevices } from "@modules/conversations/application/service/account-devices";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import {
  decodeCursor,
  encodeCursor,
} from "@modules/conversations/domain/value-object/page-cursor";
import { toPrefixQuery } from "@modules/conversations/domain/value-object/search-terms";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";

/** The messages of the account with every word searched (each also as the
 *  start of a longer one), the newest first, each with its chat. */
@injectable()
export class SearchInboxMessagesUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
  ) {}

  async execute(
    accountId: string,
    { query, deviceIds, chatId, cursor, limit }: SearchInboxMessagesDTO,
  ): Promise<MessageSearchPageDTO> {
    const serverTime = new Date().toISOString();
    const words = toPrefixQuery(query);
    const devices = await accountDevices(
      this.devicesRepository,
      accountId,
      deviceIds,
    );
    if (words === null) return { hits: [], nextCursor: null, serverTime };
    const before = cursor === undefined ? undefined : decodeCursor(cursor);
    const found = await this.conversations.searchMessages(accountId, {
      deviceIds: devices,
      chatId,
      query: words,
      before: before && { sentAt: before.at, id: before.id },
      limit: limit + 1,
    });
    const page = found.slice(0, limit);
    const chats = new Map(
      (
        await this.conversations.findChatPreviews(accountId, [
          ...new Set(page.map((message) => message.chatId)),
        ])
      ).map((preview) => [preview.id, preview.toJSON()]),
    );
    const last = page.at(-1);
    return {
      hits: page.flatMap((message) => {
        const chat = chats.get(message.chatId);
        return chat
          ? [
              {
                message: message.toJSON(),
                chat: {
                  id: chat.id,
                  deviceId: chat.deviceId,
                  type: chat.type,
                  jid: chat.jid,
                  name: chat.name,
                  phone: chat.phone,
                  username: chat.username,
                  isGroup: chat.isGroup,
                  avatarUrl: chat.avatarUrl,
                },
              },
            ]
          : [];
      }),
      nextCursor:
        found.length > limit && last
          ? encodeCursor({ at: last.sentAt, id: last.id })
          : null,
      serverTime,
    };
  }
}
