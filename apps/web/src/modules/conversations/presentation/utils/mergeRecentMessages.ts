import type {
  ChatMessage,
  ChatMessagesPage,
} from "@/modules/conversations/domain/entities/Conversation";

/** The order of the API. The ids break a tie. */
const isOlder = (a: ChatMessage, b: ChatMessage): boolean =>
  a.sentAt < b.sentAt || (a.sentAt === b.sentAt && a.id < b.id);

/**
 * Adds the newest page (newest first) to the recent messages already on screen,
 * so each poll asks for one page only, however long the conversation is.
 *
 * `nextBefore` stays at the oldest of the recent messages, where the older pages
 * start. If the two have nothing in common, there may be messages between them
 * that nobody loaded, so it starts again from the newest page.
 */
export function mergeRecentMessages(
  current: ChatMessagesPage | undefined,
  latest: ChatMessagesPage,
): ChatMessagesPage {
  const oldest = latest.messages[latest.messages.length - 1];
  if (!current || !oldest) return latest;

  const latestIds = new Set(latest.messages.map(({ id }) => id));
  if (!current.messages.some(({ id }) => latestIds.has(id))) return latest;

  const kept = current.messages.filter((message) => isOlder(message, oldest));
  return kept.length === 0
    ? latest
    : {
        // The window and the clock of the server are always the newest.
        ...latest,
        messages: [...latest.messages, ...kept],
        nextBefore: current.nextBefore,
      };
}
