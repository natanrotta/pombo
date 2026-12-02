import { inject, injectable } from "tsyringe";
import type { InboxPageDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { ListChatPreviewsDTO } from "@modules/conversations/application/dto/conversation.dto";
import { accountDevices } from "@modules/conversations/application/service/account-devices";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import {
  decodeCursor,
  encodeCursor,
} from "@modules/conversations/domain/value-object/page-cursor";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";

/** The dashboard's inbox: the chats of every device of the account (or of the
 *  ones asked for), on a tab, the most recent first, a page at a time. Only for
 *  the dashboard: an agent asks for the messages of the chat it needs. */
@injectable()
export class ListInboxUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
  ) {}

  async execute(
    accountId: string,
    { deviceIds, types, tab, search, cursor, limit }: ListChatPreviewsDTO,
  ): Promise<InboxPageDTO> {
    // One more row tells whether there is another page.
    const found = await this.conversations.listInbox(accountId, {
      deviceIds: await accountDevices(
        this.devicesRepository,
        accountId,
        deviceIds,
      ),
      types,
      tab,
      search,
      after: cursor === undefined ? undefined : decodeCursor(cursor),
      limit: limit + 1,
    });
    const page = found.slice(0, limit);
    const last = page.at(-1);
    return {
      chats: page.map((preview) => preview.toJSON()),
      nextCursor:
        found.length > limit && last?.lastMessageAt
          ? encodeCursor({ at: last.lastMessageAt, id: last.id })
          : null,
      serverTime: new Date().toISOString(),
    };
  }
}
