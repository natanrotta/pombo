import { inject, injectable } from "tsyringe";
import type {
  WaitingChatDTO,
  WaitingChatsDTO,
  WaitingMessageDTO,
} from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { ChatMessage } from "@modules/conversations/domain/entity/chat-message.entity";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { ListWaitingChatsDTO } from "@modules/replies/application/dto/waiting-chats.dto";
import type {
  IRepliesRepository,
  WaitingChat,
} from "@modules/replies/domain/repository/replies-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/** Enough to answer them, and short enough to come back if the agent stops. */
const RESERVATION_MS = 10 * 60 * 1000;

export interface WaitingChatsCaller {
  /** Only who can answer a chat takes it from the others. */
  canSend: boolean;
  /** Chats it may not answer would only be in the way. Empty means anyone. */
  allowedRecipients: string[];
}

/** What an agent has to answer, with enough context to do it. */
@injectable()
export class ListWaitingChatsUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.RepliesRepository)
    private readonly replies: IRepliesRepository,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
    { limit }: ListWaitingChatsDTO,
    { canSend, allowedRecipients }: WaitingChatsCaller,
  ): Promise<WaitingChatsDTO> {
    const device = await this.devicesRepository.findAny(accountId, deviceId);
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }
    const since = device.waitingSince;
    if (!since) return { enabled: false, chats: [], hasMore: false };

    const now = new Date();
    const { chats, hasMore } = await this.replies.listWaiting(device.id, {
      type: device.type,
      since,
      now,
      allowedRecipients,
      limit,
      messagesPerChat: device.waiting.messagesPerChat,
      reserveUntil: canSend ? new Date(now.getTime() + RESERVATION_MS) : null,
    });
    const messages = new Map(
      (
        await this.conversations.findMessages(
          accountId,
          device.id,
          chats.flatMap((chat) => chat.messageIds),
        )
      ).map((message) => [message.id, message]),
    );
    return {
      enabled: true,
      chats: chats.map((chat) => toDTO(chat, messages)),
      // Without a reservation, asking again would return the same chats.
      hasMore: canSend && hasMore,
    };
  }
}

function toDTO(
  waiting: WaitingChat,
  stored: Map<string, ChatMessage>,
): WaitingChatDTO {
  const { id, jid, phone, name, username, isGroup, windowClosesAt } =
    waiting.chat.toJSON();
  const messages = waiting.messageIds.flatMap((id) => {
    const message = stored.get(id);
    return message ? [message.toJSON()] : []; // purged just now
  });
  const idOf = new Map(
    messages.map(({ waMessageId, id }) => [waMessageId, id]),
  );
  const isNew = new Set(waiting.newMessageIds);
  return {
    id,
    jid,
    phone,
    name,
    username,
    isGroup,
    windowClosesAt,
    waitingSince: waiting.waitingSince.toISOString(),
    newMessages: waiting.newMessages,
    messages: messages.map(
      ({
        id,
        senderName,
        fromMe,
        status,
        type,
        content,
        sentAt,
      }): WaitingMessageDTO => {
        const { quotedWaMessageId, ...rest } = content ?? {};
        const replyTo = quotedWaMessageId && idOf.get(quotedWaMessageId);
        return {
          id,
          senderName,
          fromMe,
          isNew: isNew.has(id),
          type,
          content: content && rest,
          ...(replyTo ? { replyTo } : {}),
          ...(fromMe && status === "FAILED" ? { failed: true } : {}),
          sentAt,
        };
      },
    ),
  };
}
