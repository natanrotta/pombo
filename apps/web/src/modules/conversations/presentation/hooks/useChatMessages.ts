import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  infiniteQueryOptions,
  useInfiniteQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { ErrorCodes, type LiveEventDTO } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import { STALE_TIMES } from "@/core/query/staleTimes";
import { useLiveEvents } from "@/shared/hooks/useLiveEvents";
import { usePageReturn } from "@/shared/hooks/usePageReturn";
import {
  loadChatAgain,
  readChatChanges,
  type Changes,
} from "@/modules/conversations/presentation/hooks/chatHeadReads";
import {
  messagesOf,
  placeOf,
  trimMessages,
  type MessagesCache,
  type MessagesPage,
} from "@/modules/conversations/presentation/utils/messageCache";
import type { Chat } from "@/modules/conversations/domain/entities/Conversation";

/** Events come in bursts (a message, its status, its file): one read for
 *  all. */
const LIVE_BATCH_MS = 300;
/** Past this many changed messages below the newest page, the newest page is
 *  read and the older ones are left as they are: they are read again when the
 *  conversation opens again. */
const MAX_MESSAGE_READS = 10;

const GONE_CODES = new Set<string>([
  ErrorCodes.CHAT_NOT_FOUND,
  ErrorCodes.DEVICE_NOT_FOUND,
]);

/** The API says that the conversation does not exist. Not any 404: one from a
 *  proxy, during a deploy, says nothing about it. */
const isChatGone = (error: unknown): boolean =>
  error instanceof AppError &&
  error.statusCode === 404 &&
  GONE_CODES.has(error.code);

/** The events that change what the conversation shows. */
const MESSAGE_EVENTS = new Set<LiveEventDTO["type"]>([
  "message.created",
  "message.updated",
  "message.reaction",
  "media.updated",
]);

/** A conversation, a page at a time from the newest. The conversation and its
 *  prefetch share it, so both read the same way. */
export const chatMessagesOptions = (deviceId: string, chatId: string) =>
  infiniteQueryOptions({
    queryKey: queryKeys.conversations.messages(chatId),
    queryFn: async ({ pageParam, signal }): Promise<MessagesPage> => ({
      ...(await repositories.conversations.listMessages(
        deviceId,
        chatId,
        pageParam,
        signal,
      )),
      receivedAt: Date.now(),
    }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextBefore,
    staleTime: STALE_TIMES.volatile,
  });

/** Warms a conversation before it opens: the row under the pointer or the
 *  keyboard, and the top of the list while the browser is idle. Only its
 *  newest page. */
export function usePrefetchChatMessages() {
  const queryClient = useQueryClient();
  return useCallback(
    (chat: Pick<Chat, "id" | "deviceId">) =>
      void queryClient.prefetchInfiniteQuery(
        chatMessagesOptions(chat.deviceId, chat.id),
      ),
    [queryClient],
  );
}

/**
 * A conversation in reading order. It opens with the newest page; `loadOlder`
 * adds one older page at a time.
 *
 * It is not polled. The live stream patches it: a new message, or a change in
 * the newest page, reads the newest page again (`mergeHead`); a change below
 * it reads only that message. A reconnection, a resync (also every 30 s while
 * the stream is down) and a return to the page read the newest page again.
 * When it leaves the screen it keeps only its newest page, marked old.
 *
 * A send holds it (`holdChatHead`): the API may store the message before it
 * answers, so no newest page is written until the release reads it.
 */
export function useChatMessages(deviceId: string, chatId: string) {
  const queryClient = useQueryClient();
  const options = chatMessagesOptions(deviceId, chatId);
  const { queryKey } = options;
  const query = useInfiniteQuery(options);

  // Left with its newest page, marked old: opened again, it shows at once and
  // reads that page again.
  useEffect(
    () => () => {
      queryClient.setQueryData<MessagesCache>(
        queryKeys.conversations.messages(chatId),
        (data) => data && trimMessages(data),
      );
      void queryClient.invalidateQueries({
        queryKey: queryKeys.conversations.messages(chatId),
        exact: true,
        refetchType: "none",
      });
    },
    [queryClient, chatId],
  );

  const read = useCallback(
    (changes: Changes) =>
      readChatChanges(queryClient, deviceId, chatId, changes),
    [queryClient, deviceId, chatId],
  );

  /** Reads the newest page again now. */
  const refresh = useCallback(
    () => read({ head: true, older: new Set() }),
    [read],
  );

  const pending = useRef<Changes>({ head: false, older: new Set() });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const enqueue = useCallback(
    (event: LiveEventDTO) => {
      const data = queryClient.getQueryData<MessagesCache>(
        queryKeys.conversations.messages(chatId),
      );
      const place =
        event.messageId === null ? null : placeOf(data, event.messageId);
      if (event.type === "message.created" || place !== "older") {
        // New, in the newest page, or not loaded: the newest page tells.
        pending.current.head = true;
      } else if (event.messageId) {
        pending.current.older.add(event.messageId);
      }
      if (timer.current !== undefined) return;
      timer.current = setTimeout(() => {
        timer.current = undefined;
        const changes = pending.current;
        pending.current = { head: false, older: new Set() };
        if (changes.older.size > MAX_MESSAGE_READS) {
          changes.older.clear();
          changes.head = true;
        }
        void read(changes);
      }, LIVE_BATCH_MS);
    },
    [queryClient, chatId, read],
  );

  useLiveEvents({
    onEvent: (event) => {
      if (event.chatId === chatId && MESSAGE_EVENTS.has(event.type)) {
        enqueue(event);
      }
    },
    // Also every 30 s while the stream stays down (the provider's fallback).
    onResync: () => void refresh(),
    // Nothing is patched while the stream is down: the conversation is old
    // until it is read again.
    onDown: () =>
      void queryClient.invalidateQueries({
        queryKey,
        exact: true,
        refetchType: "none",
      }),
  });
  usePageReturn(() => void refresh());

  const pages = query.data?.pages;
  const messages = useMemo(() => messagesOf(pages), [pages]);
  const head = pages?.[0];
  const { fetchNextPage } = query;
  const loadOlder = useCallback(() => void fetchNextPage(), [fetchNextPage]);
  const loadAgain = useCallback(
    () => loadChatAgain(queryClient, chatId),
    [queryClient, chatId],
  );

  return {
    messages,
    isLoading: query.isLoading,
    isError: query.isError && !query.isFetchNextPageError,
    isGone: isChatGone(query.error),
    hasOlder: query.hasNextPage,
    isLoadingOlder: query.isFetchingNextPage,
    isOlderError: query.isFetchNextPageError,
    loadOlder,
    /** Loads it again from its newest page. */
    refetch: loadAgain,
    /** Official and Instagram: as new as the newest page. */
    windowClosesAt: head?.windowClosesAt ?? null,
    /** When the newest page was read, by the clock of the browser; 0 until
     *  then. A load of an older page does not change it. */
    updatedAt: head?.receivedAt ?? 0,
    /** How much the server's clock is ahead of the browser's. */
    clockOffset: head ? Date.parse(head.serverTime) - head.receivedAt : 0,
  };
}
