import type { InfiniteData } from "@tanstack/react-query";
import type {
  ChatMessage,
  ChatMessagesPage,
} from "@/modules/conversations/domain/entities/Conversation";

/** A page of a conversation, newest first, with when it arrived: its
 *  `serverTime` against the browser's clock. */
export interface MessagesPage extends ChatMessagesPage {
  receivedAt: number;
}

/** A conversation as the cache keeps it: the newest page first, each next
 *  page older (`pageParam` is the `before` it was read with). */
export type MessagesCache = InfiniteData<MessagesPage, string | null>;

/** The order of the API (`sent_at DESC, id DESC`), by the same keys it sends:
 *  ISO times in one format sort as strings. */
export function isOlder(a: ChatMessage, b: ChatMessage): boolean {
  if (a.sentAt !== b.sentAt) return a.sentAt < b.sentAt;
  return a.id < b.id;
}

/**
 * Puts a fresh newest page in place of the loaded one, after an event or after
 * events may have been missed. The fresh page is the truth down to its oldest
 * message; the older pages that were scrolled stay below it, so the reader
 * keeps them. When the fresh page does not reach what was loaded (more than a
 * page arrived meanwhile), only the fresh page is kept: the next scroll up
 * loads the rest again, with no hole.
 */
export function mergeHead(
  data: MessagesCache | undefined,
  head: MessagesPage,
): MessagesCache {
  const only: MessagesCache = { pages: [head], pageParams: [null] };
  const oldest = head.messages[head.messages.length - 1];
  if (!data || head.nextBefore === null || oldest === undefined) return only;

  const headIds = new Set(head.messages.map(({ id }) => id));
  const reaches = data.pages.some((page) =>
    page.messages.some(
      (message) => headIds.has(message.id) || isOlder(oldest, message),
    ),
  );
  if (!reaches) return only;

  const pages = [head];
  const pageParams: (string | null)[] = [null];
  data.pages.forEach((page, index) => {
    const older = page.messages.filter((message) => isOlder(message, oldest));
    if (older.length === 0) return;
    pages.push(
      older.length === page.messages.length
        ? page
        : { ...page, messages: older },
    );
    pageParams.push(data.pageParams[index] ?? null);
  });
  // The last page keeps where it ends: the next scroll up starts there.
  return { pages, pageParams };
}

/** Writes a message as it is now where it is loaded, or takes it out
 *  (`null`: deleted for this account, or cleaned up). Unchanged when it is
 *  not loaded. */
export function patchMessage(
  data: MessagesCache,
  messageId: string,
  message: ChatMessage | null,
): MessagesCache {
  let changed = false;
  const pages = data.pages.map((page) => {
    const index = page.messages.findIndex(({ id }) => id === messageId);
    if (index === -1) return page;
    changed = true;
    const messages = [...page.messages];
    if (message) messages[index] = message;
    else messages.splice(index, 1);
    return { ...page, messages };
  });
  return changed ? { ...data, pages } : data;
}

/** Where a message is loaded: in the newest page, in an older one, or not at
 *  all. */
export function placeOf(
  data: MessagesCache | undefined,
  messageId: string,
): "head" | "older" | null {
  const index =
    data?.pages.findIndex((page) =>
      page.messages.some(({ id }) => id === messageId),
    ) ?? -1;
  if (index === -1) return null;
  return index === 0 ? "head" : "older";
}

/** The messages in reading order, oldest first. A message that moved between
 *  two reads can sit in two pages for a moment: the newer page counts. */
export function messagesOf(
  pages: readonly MessagesPage[] | undefined,
): ChatMessage[] {
  if (!pages) return [];
  const seen = new Set<string>();
  const newestFirst: ChatMessage[] = [];
  for (const page of pages) {
    for (const message of page.messages) {
      if (seen.has(message.id)) continue;
      seen.add(message.id);
      newestFirst.push(message);
    }
  }
  return newestFirst.reverse();
}

/** What stays of a conversation that left the screen: its newest page, so it
 *  opens again at once, without every page that was scrolled. */
export function trimMessages(data: MessagesCache): MessagesCache {
  return data.pages.length <= 1
    ? data
    : {
        pages: data.pages.slice(0, 1),
        pageParams: data.pageParams.slice(0, 1),
      };
}
