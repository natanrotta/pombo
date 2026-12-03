import type { InfiniteData } from "@tanstack/react-query";
import type { Chat } from "@/modules/conversations/domain/entities/Conversation";

/** A loaded page of the inbox, as the cache keeps it. */
export interface InboxCachePage {
  chats: Chat[];
  nextCursor: string | null;
}

export type InboxCache<P extends InboxCachePage> = InfiniteData<
  P,
  string | null
>;

/** The order of the API (`last_message_at DESC, id DESC`), by the same keys
 * it sends: the ISO time of the last message (all in one format, so they sort
 * as strings), then the id. A chat with no message (never listed) goes last. */
export function comesBefore(a: Chat, b: Chat): boolean {
  const at = a.lastMessageAt ?? "";
  const bt = b.lastMessageAt ?? "";
  if (at !== bt) return at > bt;
  return a.id > b.id;
}

const lastOf = (chats: readonly Chat[]): Chat | undefined =>
  chats[chats.length - 1];

const insertSorted = (chats: Chat[], chat: Chat): Chat[] => {
  const index = chats.findIndex((other) => comesBefore(chat, other));
  return index === -1
    ? [...chats, chat]
    : [...chats.slice(0, index), chat, ...chats.slice(index)];
};

/**
 * Puts the chats a live event named where they belong now. `found` is what
 * the API returned for `askedIds` under the list's filter: an asked chat that
 * is not in it left the list (it was read on the "unread" tab, say). A found
 * chat moves to its place; one that sorts after everything loaded is left for
 * the next page, which will bring it. One with no message is never listed.
 */
export function patchInbox<P extends InboxCachePage>(
  data: InboxCache<P>,
  found: readonly Chat[],
  askedIds: readonly string[],
): InboxCache<P> {
  const asked = new Set(askedIds);
  let pages = data.pages.map((page) =>
    page.chats.some((chat) => asked.has(chat.id))
      ? { ...page, chats: page.chats.filter((chat) => !asked.has(chat.id)) }
      : page,
  );

  for (const chat of found) {
    // Found by its id, a chat with no message yet ("Nova conversa") is opened,
    // never listed: its first message brings it in.
    if (!chat.lastMessageAt) continue;
    const target = pages.findIndex((page) => {
      const last = lastOf(page.chats);
      return last !== undefined && comesBefore(chat, last);
    });
    const lastIndex = pages.length - 1;
    const index =
      target !== -1
        ? target
        : pages[lastIndex]?.nextCursor === null
          ? lastIndex
          : -1;
    if (index === -1) continue;
    pages = pages.map((page, i) =>
      i === index ? { ...page, chats: insertSorted(page.chats, chat) } : page,
    );
  }
  return { ...data, pages };
}

/**
 * Puts a fresh first page in place of the loaded one, after events may have
 * been missed. The fresh page is the truth down to its last chat: a loaded
 * chat above that point that it does not have left the list. Below it, what
 * was loaded stays, and the next page still starts where it did.
 */
export function mergeInboxHead<P extends InboxCachePage>(
  data: InboxCache<P>,
  head: P,
): InboxCache<P> {
  const [first, ...rest] = data.pages;
  const boundary = lastOf(head.chats);
  if (!first || head.nextCursor === null || !boundary) {
    return { pages: [head], pageParams: data.pageParams.slice(0, 1) };
  }
  const fresh = new Set(head.chats.map(({ id }) => id));
  const below = (chats: Chat[]) =>
    chats.filter((chat) => !fresh.has(chat.id) && comesBefore(boundary, chat));
  return {
    ...data,
    pages: [
      {
        ...head,
        chats: [...head.chats, ...below(first.chats)],
        nextCursor: first.nextCursor,
      },
      ...rest.map((page) => ({ ...page, chats: below(page.chats) })),
    ],
  };
}

/** Only the first page: what a list keeps while nobody looks at it, so that
 *  opening it again reads one page and not every one that was scrolled. */
export function trimInbox<P extends InboxCachePage>(
  data: InboxCache<P>,
): InboxCache<P> {
  return data.pages.length <= 1
    ? data
    : {
        pages: data.pages.slice(0, 1),
        pageParams: data.pageParams.slice(0, 1),
      };
}
