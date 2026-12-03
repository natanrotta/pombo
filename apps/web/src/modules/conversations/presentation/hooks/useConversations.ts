import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  queryOptions,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import { STALE_TIMES } from "@/core/query/staleTimes";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import { useLiveEvents } from "@/shared/hooks/useLiveEvents";
import {
  clearInboxUnread,
  refreshInboxChats,
} from "@/modules/conversations/presentation/hooks/inboxQueries";
import { mergeRecentMessages } from "@/modules/conversations/presentation/utils/mergeRecentMessages";
import type {
  Chat,
  ChatMessagesPage,
  ChatRef,
} from "@/modules/conversations/domain/entities/Conversation";

/** Events come in bursts (a message, then its status): one read for all. */
const SUMMARY_LIVE_DELAY_MS = 1_000;
const MESSAGES_POLL_INTERVAL_MS = 4_000;

const GONE_CODES = new Set<string>([
  ErrorCodes.CHAT_NOT_FOUND,
  ErrorCodes.DEVICE_NOT_FOUND,
]);

/** The API says that the conversation does not exist. Not any 404: one from a
 *  proxy, during a deploy, says nothing about it. */
const isGone = (error: unknown): boolean =>
  error instanceof AppError &&
  error.statusCode === 404 &&
  GONE_CODES.has(error.code);

/** Whether a chat of any device of the account has a message not read: the
 *  dot on the menu. Read again when the live stream says that a message came
 *  or a chat changed, when it drops, when it came back, every 30 s while it
 *  stays down, and when the window gets focus. */
export function useInboxSummary() {
  const queryClient = useQueryClient();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const refresh = useCallback(() => {
    if (timer.current !== undefined) return;
    timer.current = setTimeout(() => {
      timer.current = undefined;
      void queryClient.invalidateQueries({
        queryKey: queryKeys.conversations.summary(),
      });
    }, SUMMARY_LIVE_DELAY_MS);
  }, [queryClient]);
  useEffect(() => () => clearTimeout(timer.current), []);

  useLiveEvents({
    onEvent: ({ type }) => {
      if (
        type === "message.created" ||
        type === "chat.updated" ||
        type === "device.updated"
      ) {
        refresh();
      }
    },
    // Also every 30 s while the stream stays down (the provider's fallback).
    onResync: refresh,
    // Once per outage. A stream refused for an expired session opens again
    // only once a request renews it: this one does, through the HTTP client,
    // and the fallback's reads keep doing it while the outage lasts.
    onDown: refresh,
  });

  return useQuery({
    queryKey: queryKeys.conversations.summary(),
    queryFn: ({ signal }) => repositories.conversations.getSummary(signal),
    staleTime: STALE_TIMES.volatile,
    refetchOnWindowFocus: true,
    select: (summary) => summary.unreadChats > 0,
  });
}

/** The newest page of a conversation, added to what was loaded of it. The
 *  conversation and its prefetch share it, so both read the same way. */
const recentMessagesOptions = (
  queryClient: QueryClient,
  deviceId: string,
  chatId: string,
) => {
  const queryKey = queryKeys.conversations.messages(chatId);
  return queryOptions({
    queryKey,
    queryFn: async ({ signal }) => {
      const latest = await repositories.conversations.listMessages(
        deviceId,
        chatId,
        null,
        signal,
      );
      return mergeRecentMessages(
        queryClient.getQueryData<ChatMessagesPage>(queryKey),
        latest,
      );
    },
    staleTime: STALE_TIMES.volatile,
  });
};

/** Warms a conversation before it opens: the row under the pointer or the
 *  keyboard, and the top of the list while the browser is idle. */
export function usePrefetchChatMessages() {
  const queryClient = useQueryClient();
  return useCallback(
    (chat: Pick<Chat, "id" | "deviceId">) =>
      void queryClient.prefetchQuery(
        recentMessagesOptions(queryClient, chat.deviceId, chat.id),
      ),
    [queryClient],
  );
}

/**
 * A conversation in reading order. It opens with the newest page; `loadOlder`
 * adds one page at a time.
 *
 * The two parts are apart on purpose. Only the newest page is polled and added
 * to the recent messages, so the cost of a poll does not grow with what was
 * loaded. The older pages are loaded once, start where the recent messages end,
 * and are forgotten when the conversation closes. So what changes outside the
 * newest page (a status, or a message that arrives very late) shows up only when
 * the conversation opens again.
 *
 * @param isPaused stops the polling, while a load could show a message that is
 *   also on screen as a pending reply (see `useOfficialReplies`).
 */
export function useChatMessages(
  deviceId: string,
  chatId: string,
  isPaused = false,
) {
  const queryClient = useQueryClient();
  const recent = useQuery({
    ...recentMessagesOptions(queryClient, deviceId, chatId),
    refetchInterval: ({ state }) =>
      isPaused || isGone(state.error) ? false : MESSAGES_POLL_INTERVAL_MS,
  });

  const start = recent.data?.nextBefore ?? null;
  const older = useInfiniteQuery({
    queryKey: queryKeys.conversations.olderMessages(chatId, start),
    queryFn: ({ pageParam, signal }) =>
      repositories.conversations.listMessages(
        deviceId,
        chatId,
        pageParam,
        signal,
      ),
    initialPageParam: start,
    getNextPageParam: (page) => page.nextBefore,
    // Only `loadOlder` asks for a page, the first one included.
    enabled: false,
    gcTime: 0,
  });

  const { fetchNextPage } = older;
  const loadOlder = useCallback(() => void fetchNextPage(), [fetchNextPage]);
  // Not `recent.data`: it also has the clock, which changes with each poll.
  const recentMessages = recent.data?.messages;
  const messages = useMemo(
    () =>
      [
        ...(recentMessages ?? []),
        ...(older.data?.pages.flatMap((page) => page.messages) ?? []),
      ].reverse(),
    [recentMessages, older.data],
  );

  return {
    messages,
    isLoading: recent.isLoading,
    isError: recent.isError,
    isGone: isGone(recent.error),
    hasOlder: older.data ? older.hasNextPage : start !== null,
    isLoadingOlder: older.isFetching,
    isOlderError: older.isError,
    loadOlder,
    windowClosesAt: recent.data?.windowClosesAt ?? null,
    /** When this was loaded, by the clock of the browser; 0 until then. */
    updatedAt: recent.dataUpdatedAt,
    /** How much the server's clock is ahead of the browser's. */
    clockOffset: recent.data
      ? Date.parse(recent.data.serverTime) - recent.dataUpdatedAt
      : 0,
  };
}

export type ChatMessagesState = ReturnType<typeof useChatMessages>;

/** Loads a conversation now, when the caller knows it changed, and its line in
 *  the list. Waits only for the conversation. */
export function useRefreshChatMessages(chatId: string) {
  const queryClient = useQueryClient();
  return useCallback(() => {
    void refreshInboxChats(queryClient, [chatId]);
    return queryClient.invalidateQueries({
      queryKey: queryKeys.conversations.messages(chatId),
    });
  }, [queryClient, chatId]);
}

/** Drops a load of the conversation that is on its way. */
export function useCancelChatMessages(chatId: string) {
  const queryClient = useQueryClient();
  return useCallback(
    () =>
      queryClient.cancelQueries({
        queryKey: queryKeys.conversations.messages(chatId),
      }),
    [queryClient, chatId],
  );
}

export function useMarkChatRead() {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (chat: ChatRef) => repositories.conversations.markRead(chat),
    // Its line in the lists at once, then as the API has it (out of the
    // "unread" tab); and the dot on the menu. Neither holds the mutation.
    onSuccess: (_result, chat) => {
      clearInboxUnread(queryClient, chat.id);
      void refreshInboxChats(queryClient, [chat.id]);
      void queryClient.invalidateQueries({
        queryKey: queryKeys.conversations.summary(),
      });
    },
    onError: (error) => handleError(error),
  });
}

export function useDownloadMedia(chat: Pick<ChatRef, "deviceId" | "type">) {
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (messageId: string) =>
      repositories.conversations.downloadMedia(chat, messageId),
    onError: (error) => handleError(error),
  });
}
