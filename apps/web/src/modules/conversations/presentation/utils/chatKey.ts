import type { Chat } from "@/modules/conversations/domain/entities/Conversation";

/** One person can talk to two of the devices: the jid alone is not enough. */
export const chatKey = ({
  deviceId,
  jid,
}: Pick<Chat, "deviceId" | "jid">): string => `${deviceId}:${jid}`;
