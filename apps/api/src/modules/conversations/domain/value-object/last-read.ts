import type { ChatMessage } from "../entity/chat-message.entity";

/** Whether the message that the caller read is still the newest one of its
 *  chat. `newest` is the chat's newest message, if any. A reaction is not a
 *  message, so it never makes a chat newer. */
export function hasReadLatest(
  newest: ChatMessage | undefined,
  lastMessageId: string,
): boolean {
  return newest?.id === lastMessageId;
}
