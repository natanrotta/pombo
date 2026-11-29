import { useCallback, useMemo } from "react";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import { STALE_TIMES } from "@/core/query/staleTimes";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import { mergeRecentMessages } from "@/modules/conversations/presentation/utils/mergeRecentMessages";
import type { ChatMessagesPage } from "@/modules/conversations/domain/entities/Conversation";

const CHATS_POLL_INTERVAL_MS = 5_000;
const MESSAGES_POLL_INTERVAL_MS = 4_000;

/** The conversations of one device, or of all of them when `deviceId` is empty,
 *  most recent first. Polled: this is the inbox. */
export function useChats(deviceId: string, search: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.conversations.chats(deviceId, search),
    queryFn: ({ signal }) =>
      repositories.conversations.listChats(deviceId, search, signal),
    enabled,
    staleTime: STALE_TIMES.volatile,
    refetchInterval: CHATS_POLL_INTERVAL_MS,
    // Keeps the list while typing a search, but never shows the conversations of
    // one filter under another.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === deviceId ? previous : undefined,
  });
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
 */
export function useChatMessages(deviceId: string, chatJid: string) {
  const queryClient = useQueryClient();
  const recentKey = queryKeys.conversations.messages(deviceId, chatJid);
  const recent = useQuery({
    queryKey: recentKey,
    queryFn: async ({ signal }) => {
      const latest = await repositories.conversations.listMessages(
        deviceId,
        chatJid,
        null,
        signal,
      );
      return mergeRecentMessages(
        queryClient.getQueryData<ChatMessagesPage>(recentKey),
        latest,
      );
    },
    staleTime: STALE_TIMES.volatile,
    refetchInterval: MESSAGES_POLL_INTERVAL_MS,
  });

  const start = recent.data?.nextBefore ?? null;
  const older = useInfiniteQuery({
    queryKey: queryKeys.conversations.olderMessages(deviceId, chatJid, start),
    queryFn: ({ pageParam, signal }) =>
      repositories.conversations.listMessages(
        deviceId,
        chatJid,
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
  const messages = useMemo(
    () =>
      [
        ...(recent.data?.messages ?? []),
        ...(older.data?.pages.flatMap((page) => page.messages) ?? []),
      ].reverse(),
    [recent.data, older.data],
  );

  return {
    messages,
    isLoading: recent.isLoading,
    isError: recent.isError,
    hasOlder: older.data ? older.hasNextPage : start !== null,
    isLoadingOlder: older.isFetching,
    isOlderError: older.isError,
    loadOlder,
  };
}

/** Loads a conversation now, when the caller knows it changed, and its line in
 *  the list. Waits only for the conversation. */
export function useRefreshChatMessages(deviceId: string, chatJid: string) {
  const queryClient = useQueryClient();
  return useCallback(() => {
    void queryClient.invalidateQueries({
      queryKey: queryKeys.conversations.allChats(),
    });
    return queryClient.invalidateQueries({
      queryKey: queryKeys.conversations.messages(deviceId, chatJid),
    });
  }, [queryClient, deviceId, chatJid]);
}

export function useMarkChatRead(deviceId: string) {
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (chatJid: string) =>
      repositories.conversations.markRead(deviceId, chatJid),
    onError: (error) => handleError(error),
  });
}

export function useDownloadMedia(deviceId: string) {
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (messageId: string) =>
      repositories.conversations.downloadMedia(deviceId, messageId),
    onError: (error) => handleError(error),
  });
}
