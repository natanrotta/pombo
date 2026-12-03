import type { ApiTokenRecipientRule, DeviceType } from "@pingo/shared-types";
import type { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import type { Chat } from "@modules/conversations/domain/entity/chat.entity";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import { ForbiddenError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

interface Target {
  accountId: string;
  device: { id: string; type: DeviceType };
  /** As the channel names chats (`chatKeyOf`), or a phone, digits only. */
  key: string;
}

/**
 * The device's chat that a key names, preferring the one where the person
 * wrote. On WhatsApp a phone's jid (`…@s.whatsapp.net`) and the person's LID
 * chat can be two chats: the one with `hasWritten` wins.
 */
export async function knownChatOf(
  conversations: IConversationsRepository,
  channels: ChannelRegistry,
  { accountId, device, key }: Target,
): Promise<Chat | null> {
  if (/^\d+$/.test(key)) {
    return conversations.findChatByPhone(accountId, device.id, key);
  }
  if (channels.capabilities(device.type).chatKey !== "jid") {
    return conversations.findChatById(accountId, device.id, key);
  }
  const chat = await conversations.findChat(accountId, device.id, key);
  if (chat?.hasWritten) return chat;
  const [, phone] = /^(\d+)@s\.whatsapp\.net$/.exec(key) ?? [];
  if (!phone) return chat;
  const byPhone = await conversations.findChatByPhone(
    accountId,
    device.id,
    phone,
  );
  return byPhone?.hasWritten ? byPhone : (chat ?? byPhone);
}

/** A token whose rule is `known` acts only where the person already wrote
 *  (`Chat.hasWritten`: a group the number is in counts). */
export function assertKnownChat(
  rule: ApiTokenRecipientRule,
  chat: Chat | null,
): void {
  if (rule === "known" && !chat?.hasWritten) {
    throw new ForbiddenError(
      "This token acts only where the person already wrote to the device",
      undefined,
      ErrorCodes.RECIPIENT_NOT_KNOWN,
    );
  }
}

/** `assertKnownChat` for a chat named by a key; looks nothing up for
 *  `anyone`. */
export async function assertKnownRecipient(
  conversations: IConversationsRepository,
  channels: ChannelRegistry,
  rule: ApiTokenRecipientRule,
  target: Target,
): Promise<void> {
  if (rule !== "known") return;
  assertKnownChat(rule, await knownChatOf(conversations, channels, target));
}
