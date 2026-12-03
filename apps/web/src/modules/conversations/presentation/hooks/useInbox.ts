import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type { LiveEventDTO } from "@pingo/shared-types";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import { STALE_TIMES } from "@/core/query/staleTimes";
import { useLiveEvents } from "@/shared/hooks/useLiveEvents";
import { usePageReturn } from "@/shared/hooks/usePageReturn";
import {
  inboxQueryOptions,
  refreshInboxChats,
  refreshInboxHeads,
  type InboxListPage,
} from "@/modules/conversations/presentation/hooks/inboxQueries";
import { usePrefetchChatMessages } from "@/modules/conversations/presentation/hooks/useConversations";
import {
  trimInbox,
  type InboxCache,
} from "@/modules/conversations/presentation/utils/inboxCache";
import type {
  Chat,
  InboxFilter,
} from "@/modules/conversations/domain/entities/Conversation";

/** Events come in bursts (a message, its status, the chat's read): one read
 *  of every chat they name. */
const LIVE_BATCH_MS = 300;
/** A device's changes come in bursts too (its status, then its name). */
const DEVICE_BATCH_MS = 1_000;
/** The conversations warmed while the browser is idle. */
const IDLE_PREFETCH_COUNT = 3;

/** Every device, every channel: what a link to a chat reads it with. */
const ANY_CHAT: InboxFilter = {
  tab: "all",
  deviceIds: [],
  channel: null,
  search: "",
};

/** Whether the event changes a chat's line: a message came or went, the chat
 *  was read or renamed, or its last message changed. */
function namesLine(event: LiveEventDTO, loaded: Chat | undefined): boolean {
  switch (event.type) {
    case "message.created":
    case "chat.updated":
      return true;
    case "message.updated":
      return (
        loaded !== undefined &&
        event.messageId !== null &&
        loaded.lastMessage?.id === event.messageId
      );
    default:
      return false;
  }
}

/**
 * The inbox under a filter, a page at a time, the most recent first. It is
 * not polled: the live stream patches it (`refreshInboxChats`), and a
 * reconnection reads its first page again (`refreshInboxHeads`). When the list
 * leaves the screen it keeps only its first page, marked old.
 */
export function useInboxChats(filter: InboxFilter, enabled = true) {
  const queryClient = useQueryClient();
  const query = useInfiniteQuery({
    ...inboxQueryOptions(filter),
    enabled,
    // A new tab, filter or search keeps the old list on screen, dimmed, until
    // its own arrives.
    placeholderData: keepPreviousData,
  });

  const { queryKey } = inboxQueryOptions(filter);
  const keyHash = JSON.stringify(queryKey);
  useEffect(
    () => () => {
      queryClient.setQueryData<InboxCache<InboxListPage>>(
        queryKey,
        (data) => data && trimInbox(data),
      );
      void queryClient.invalidateQueries({
        queryKey,
        exact: true,
        refetchType: "none",
      });
    },
    // `queryKey` is new on each render; its hash is not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queryClient, keyHash],
  );

  const pending = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const enqueue = useCallback(
    (chatId: string) => {
      pending.current.add(chatId);
      if (timer.current !== undefined) return;
      timer.current = setTimeout(() => {
        timer.current = undefined;
        const ids = [...pending.current];
        pending.current.clear();
        void refreshInboxChats(queryClient, ids);
      }, LIVE_BATCH_MS);
    },
    [queryClient],
  );

  const pages = query.data?.pages;
  const chats = useMemo(() => {
    // A chat can sit in two pages for a moment (it moved up between two
    // loads): the first one counts.
    const seen = new Set<string>();
    return (pages ?? [])
      .flatMap((page) => page.chats)
      .filter((chat) => !seen.has(chat.id) && Boolean(seen.add(chat.id)));
  }, [pages]);
  // Read when an event comes, never while rendering.
  const byId = useRef(new Map<string, Chat>());
  useEffect(() => {
    byId.current = new Map(chats.map((chat) => [chat.id, chat]));
  }, [chats]);

  // A device that changed (renamed, removed, reconnected) can change many
  // lines at once: the first page is read again, once for a burst.
  const headsTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(() => () => clearTimeout(headsTimer.current), []);
  const refreshHeadsSoon = useCallback(() => {
    if (headsTimer.current !== undefined) return;
    headsTimer.current = setTimeout(() => {
      headsTimer.current = undefined;
      void refreshInboxHeads(queryClient);
    }, DEVICE_BATCH_MS);
  }, [queryClient]);

  useLiveEvents(
    {
      onEvent: (event) => {
        if (event.type === "device.updated") {
          // The names and the filter of the inbox come from the devices.
          void queryClient.invalidateQueries({
            queryKey: queryKeys.devices.list(),
          });
          refreshHeadsSoon();
        } else if (
          event.chatId &&
          namesLine(event, byId.current.get(event.chatId))
        ) {
          enqueue(event.chatId);
        }
      },
      onResync: () => void refreshInboxHeads(queryClient),
      // Nothing is patched while the stream is down: every list is old until
      // it is read again (a resync, a return to the page, or a new mount).
      onDown: () =>
        void queryClient.invalidateQueries({
          queryKey: queryKeys.conversations.allChats(),
          refetchType: "none",
        }),
    },
    enabled,
  );
  // Back to the page: what happened while it was away (a sleeping laptop, a
  // stream that died quietly) is read again.
  usePageReturn(() => void refreshInboxHeads(queryClient), enabled);

  const first = pages?.[0];
  return {
    chats,
    isLoading: query.isLoading,
    isError: query.isError,
    /** The old list is on screen while this one loads. */
    isPlaceholderData: query.isPlaceholderData,
    hasNextPage: query.hasNextPage,
    isFetchingNextPage: query.isFetchingNextPage,
    /** The last next page failed: the list asks for it again by hand. */
    hasLoadMoreFailed: query.isFetchNextPageError,
    fetchNextPage: query.fetchNextPage,
    refetch: query.refetch,
    /** When the list was last written, by the browser's clock. */
    updatedAt: query.dataUpdatedAt,
    /** How much the server's clock is ahead of the browser's. */
    clockOffset: first ? Date.parse(first.serverTime) - first.receivedAt : 0,
  };
}

export type InboxChatsState = ReturnType<typeof useInboxChats>;

/**
 * A chat by its id, for a link that opens one the list does not have (another
 * filter, or further down). It has no listener of its own: the list's
 * (`useInboxChats`, always mounted beside it) reads again the chats an event
 * names, and that marks this one old too (`refreshInboxChats`).
 */
export function useInboxChat(chatId: string | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.conversations.chat(chatId ?? ""),
    queryFn: async ({ signal }) =>
      (
        await repositories.conversations.findInboxChats(
          ANY_CHAT,
          chatId ? [chatId] : [],
          signal,
        )
      )[0] ?? null,
    // Kept current only while the inbox is on screen: opened again later, it
    // is read again.
    staleTime: STALE_TIMES.volatile,
    enabled: enabled && chatId !== null,
  });
}

/** While the browser is idle, warms the conversations at the top of the
 *  list, once per list. */
export function usePrefetchTopChats(chats: readonly Chat[], listKey: string) {
  const prefetch = usePrefetchChatMessages();
  const done = useRef<string | null>(null);
  const top = chats.slice(0, IDLE_PREFETCH_COUNT);
  const topKey = top.map(({ id }) => id).join(",");
  const latest = useRef(top);
  latest.current = top;

  useEffect(() => {
    if (!topKey || done.current === listKey) return;
    const run = () => {
      done.current = listKey;
      for (const chat of latest.current) prefetch(chat);
    };
    if (typeof window.requestIdleCallback === "function") {
      const handle = window.requestIdleCallback(run, { timeout: 5_000 });
      return () => window.cancelIdleCallback(handle);
    }
    const handle = setTimeout(run, 2_000);
    return () => clearTimeout(handle);
  }, [listKey, topKey, prefetch]);
}
