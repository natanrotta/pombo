import type { ChatMessage } from "../entity/chat-message.entity";

/** How far back the last message the caller read is looked for. */
export const RECENT_MESSAGES = 20;

/** Whether nothing but reactions came after the message that the caller read.
 *  `recent` is the newest messages of its chat, newest first. */
export function hasReadLatest(
  recent: ChatMessage[],
  lastMessageId: string,
): boolean {
  const position = recent.findIndex(({ id }) => id === lastMessageId);
  return (
    position >= 0 &&
    recent.slice(0, position).every((message) => message.isReaction)
  );
}
