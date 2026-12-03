import {
  infiniteQueryOptions,
  type Query,
  type QueryClient,
} from "@tanstack/react-query";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import {
  inTurn,
  onceMore,
  untilIdle,
} from "@/modules/conversations/presentation/hooks/queryTurns";
import {
  mergeInboxHead,
  patchInbox,
  type InboxCache,
} from "@/modules/conversations/presentation/utils/inboxCache";
import type {
  Chat,
  InboxFilter,
  InboxPage,
} from "@/modules/conversations/domain/entities/Conversation";

/** A page of the inbox, with when it arrived: its `serverTime` against the
 *  browser's clock. */
export interface InboxListPage extends InboxPage {
  receivedAt: number;
}

/** The list of a filter. Its filter rides in `meta`, so whoever patches the
 *  cache can read the same list again. No polling: the live stream keeps it
 *  current (see `refreshInboxChats`). */
export const inboxQueryOptions = (filter: InboxFilter) =>
  infiniteQueryOptions({
    queryKey: queryKeys.conversations.inbox(filter),
    queryFn: async ({ pageParam, signal }): Promise<InboxListPage> => ({
      ...(await repositories.conversations.listInbox(
        filter,
        pageParam,
        signal,
      )),
      receivedAt: Date.now(),
    }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    meta: { inboxFilter: filter },
  });

const filterOf = (query: Query): InboxFilter | undefined =>
  query.meta?.inboxFilter as InboxFilter | undefined;

/** The lists on screen, each with its filter. */
const activeLists = (queryClient: QueryClient) =>
  queryClient
    .getQueryCache()
    .findAll({ queryKey: queryKeys.conversations.allChats(), type: "active" })
    .flatMap((query) => {
      const filter = filterOf(query);
      return filter ? [{ query, filter }] : [];
    });

/**
 * Reads these chats again and puts them where they belong in every list on
 * screen: up to the top with a new message, with their unread count and last
 * message, in when they are new, out when they left the filter. Each list
 * reads and writes in turn. A read that fails is tried once more; if it fails
 * again, the lists read their first page again (`refreshInboxHeads`), so a
 * change is never lost in silence.
 */
export async function refreshInboxChats(
  queryClient: QueryClient,
  chatIds: readonly string[],
): Promise<void> {
  const ids = [...new Set(chatIds)];
  if (ids.length === 0) return;
  // A chat a link opened, read by its id (`useInboxChat`).
  for (const id of ids) {
    void queryClient.invalidateQueries({
      queryKey: queryKeys.conversations.chat(id),
      exact: true,
    });
  }
  const results = await Promise.allSettled(
    activeLists(queryClient).map(({ query, filter }) =>
      inTurn(query, async () => {
        const found = await onceMore(() =>
          repositories.conversations.findInboxChats(filter, ids),
        );
        if (!(await untilIdle(queryClient, query))) return;
        queryClient.setQueryData<InboxCache<InboxListPage>>(
          query.queryKey,
          (data) => data && patchInbox(data, found, ids),
        );
      }),
    ),
  );
  if (results.some(({ status }) => status === "rejected")) {
    await refreshInboxHeads(queryClient);
  }
}

/**
 * After events may have been missed: each list on screen reads its first page
 * again and takes it as the truth (`mergeInboxHead`), without reading again
 * every page that was scrolled. The lists not on screen are only marked old,
 * so they are read when they open.
 */
export async function refreshInboxHeads(
  queryClient: QueryClient,
): Promise<void> {
  void queryClient.invalidateQueries({
    queryKey: queryKeys.conversations.allChats(),
    type: "inactive",
    refetchType: "none",
  });
  void queryClient.invalidateQueries({
    queryKey: queryKeys.conversations.chatsById(),
  });
  await Promise.all(
    activeLists(queryClient).map(({ query, filter }) =>
      inTurn(query, async () => {
        try {
          const head = await repositories.conversations.listInbox(filter, null);
          const receivedAt = Date.now();
          if (!(await untilIdle(queryClient, query))) return;
          queryClient.setQueryData<InboxCache<InboxListPage>>(
            query.queryKey,
            (data) => data && mergeInboxHead(data, { ...head, receivedAt }),
          );
        } catch {
          // Read again on the next resync.
        }
      }),
    ),
  );
}

/**
 * A chat that was just read shows no unread count, at once, in every list
 * that has it; the read again that follows (`refreshInboxChats`) takes it out
 * of the "unread" tab.
 */
export function clearInboxUnread(
  queryClient: QueryClient,
  chatId: string,
): void {
  const clear = (chat: Chat): Chat =>
    chat.id === chatId && chat.unreadCount > 0
      ? { ...chat, unreadCount: 0 }
      : chat;
  for (const { query } of activeLists(queryClient)) {
    queryClient.setQueryData<InboxCache<InboxListPage>>(
      query.queryKey,
      (data) =>
        data && {
          ...data,
          pages: data.pages.map((page) =>
            page.chats.some((chat) => chat.id === chatId)
              ? { ...page, chats: page.chats.map(clear) }
              : page,
          ),
        },
    );
  }
  queryClient.setQueryData<Chat | null>(
    queryKeys.conversations.chat(chatId),
    (chat) => chat && clear(chat),
  );
}

/**
 * A chat that was deleted leaves every list at once, on screen or not, and
 * the chat read by its id; the read again that follows (`refreshInboxChats`)
 * confirms it, or puts it back if the delete failed.
 */
export function removeInboxChat(
  queryClient: QueryClient,
  chatId: string,
): void {
  queryClient.setQueriesData<InboxCache<InboxListPage>>(
    { queryKey: queryKeys.conversations.allChats() },
    (data) =>
      data && "pages" in data
        ? {
            ...data,
            pages: data.pages.map((page) =>
              page.chats.some((chat) => chat.id === chatId)
                ? {
                    ...page,
                    chats: page.chats.filter((chat) => chat.id !== chatId),
                  }
                : page,
            ),
          }
        : data,
  );
  queryClient.removeQueries({
    queryKey: queryKeys.conversations.chat(chatId),
    exact: true,
  });
}
