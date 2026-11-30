import { inject, injectable } from "tsyringe";
import type { ChatMessageDTO, DeviceType } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type {
  SearchMessagesDTO,
  SearchOfficialMessagesDTO,
} from "@modules/conversations/application/dto/conversation.dto";
import type { Chat } from "@modules/conversations/domain/entity/chat.entity";
import type {
  IConversationsRepository,
  MessagePosition,
} from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

const BATCH_SIZE = 500;
/** How far back one search looks, so a busy number cannot hold the API busy. */
const MAX_SCANNED = 5000;

/**
 * Finds text in recent messages, newest first. The content is encrypted, so the
 * database cannot search it: the messages are decrypted here, in batches. The
 * retention window is what keeps that affordable. As in `ListChatsUseCase`, the
 * caller says which type of device it is for.
 */
@injectable()
export class SearchMessagesUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
    { query, limit, ...target }: SearchMessagesDTO | SearchOfficialMessagesDTO,
    type: DeviceType = "WHATSAPP",
  ): Promise<ChatMessageDTO[]> {
    const device = await (type === "WHATSAPP"
      ? this.devicesRepository.findById(accountId, deviceId)
      : this.devicesRepository.findOfficial(accountId, deviceId));
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }

    const { chatId, chatJid }: { chatId?: string; chatJid?: string } = target;
    let chat: Chat | null = null;
    if (chatId !== undefined) {
      chat = await this.conversations.findChatById(device.id, chatId);
      if (!chat) return [];
    } else if (chatJid !== undefined) {
      chat = await this.conversations.findChat(device.id, chatJid);
      if (!chat) return [];
    }

    const term = query.toLowerCase();
    const matches: ChatMessageDTO[] = [];
    let before: MessagePosition | undefined;
    for (let scanned = 0; scanned < MAX_SCANNED; scanned += BATCH_SIZE) {
      const batch = await this.conversations.listMessages(device.id, {
        chatId: chat?.id,
        before,
        limit: BATCH_SIZE,
      });
      for (const message of batch) {
        if (!message.matches(term)) continue;
        matches.push(message.toJSON());
        if (matches.length === limit) return matches;
      }
      const last = batch.at(-1);
      if (!last || batch.length < BATCH_SIZE) break;
      before = { sentAt: last.sentAt, id: last.id };
    }
    return matches;
  }
}
