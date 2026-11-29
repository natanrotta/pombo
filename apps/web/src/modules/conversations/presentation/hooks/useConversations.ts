import { useCallback } from "react";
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

const CHATS_POLL_INTERVAL_MS = 5_000;
const MESSAGES_POLL_INTERVAL_MS = 4_000;

/** A device's conversations, most recent first. Polled: this is the inbox. */
export function useChats(deviceId: string, search: string) {
  return useQuery({
    queryKey: queryKeys.conversations.chats(deviceId, search),
    queryFn: ({ signal }) =>
      repositories.conversations.listChats(deviceId, search, signal),
    enabled: Boolean(deviceId),
    staleTime: STALE_TIMES.volatile,
    refetchInterval: CHATS_POLL_INTERVAL_MS,
    // Keeps the list while typing a search, but never shows one device's
    // conversations under another.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === deviceId ? previous : undefined,
  });
}

/** A conversation, newest message first, with older pages on demand. */
export function useChatMessages(deviceId: string, chatJid: string) {
  return useInfiniteQuery({
    queryKey: queryKeys.conversations.messages(deviceId, chatJid),
    queryFn: ({ pageParam, signal }) =>
      repositories.conversations.listMessages(
        deviceId,
        chatJid,
        pageParam,
        signal,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextBefore,
    staleTime: STALE_TIMES.volatile,
    // Each poll loads every open page again, so more pages poll less often.
    refetchInterval: (query) =>
      MESSAGES_POLL_INTERVAL_MS * (query.state.data?.pages.length ?? 1),
  });
}

/** Loads a conversation now, when the caller knows it changed, and its line in
 *  the list. Waits only for the conversation. */
export function useRefreshChatMessages(deviceId: string, chatJid: string) {
  const queryClient = useQueryClient();
  return useCallback(
    () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.conversations.deviceChats(deviceId),
      });
      return queryClient.invalidateQueries({
        queryKey: queryKeys.conversations.messages(deviceId, chatJid),
      });
    },
    [queryClient, deviceId, chatJid],
  );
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
