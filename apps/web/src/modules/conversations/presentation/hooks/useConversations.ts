import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import { STALE_TIMES } from "@/core/query/staleTimes";
import { useLiveEvents } from "@/shared/hooks/useLiveEvents";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import {
  clearInboxUnread,
  refreshInboxChats,
  removeInboxChat,
} from "@/modules/conversations/presentation/hooks/inboxQueries";
import type {
  Chat,
  ChatRef,
} from "@/modules/conversations/domain/entities/Conversation";

/** Events come in bursts (a message, then its status): one read for all. */
const SUMMARY_LIVE_DELAY_MS = 1_000;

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

/** Marks a conversation as read in Pingo (the receipts follow on the API's
 *  queue). It runs by itself while the conversation is on screen
 *  (`useAutoMarkRead`), so a failure says nothing: that hook tries again. */
export function useMarkChatRead() {
  const queryClient = useQueryClient();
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
  });
}

/** On screen this long before it counts as seen: a chat passed through with
 *  the arrows is not read. */
const READ_DWELL_MS = 800;
/** While messages keep coming, one mark at most this often. */
const READ_EVERY_MS = 3_000;

/** Each unread state is marked at most this often: once, and once more after
 *  an error or when the chat still has unread messages after the mark. */
const MARKS_PER_STATE = 2;

/**
 * Marks the conversation as read while its newest messages are on screen:
 * once they have been there a moment (`READ_DWELL_MS`), and again for what
 * comes after, no more often than `READ_EVERY_MS` (the newest unread is marked
 * then). A page in another tab, minimized, or scrolled up to older messages
 * reads nothing. The unread state is `chat:unreadCount:lastMessageAt`: a mark
 * that failed, or that left the chat unread (a message came meanwhile), is
 * tried once more (`MARKS_PER_STATE`), and any new message is a new state.
 */
export function useAutoMarkRead(
  chat: Pick<
    Chat,
    "id" | "deviceId" | "type" | "jid" | "unreadCount" | "lastMessageAt"
  >,
  isOnScreen: boolean,
) {
  const { mutate } = useMarkChatRead();
  /** The unread state last marked, and how many times. */
  const marked = useRef<{ state: string; times: number } | null>(null);
  const markedAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Bumped by a failure, so the same state is looked at again. */
  const [failures, setFailures] = useState(0);
  const unread =
    chat.unreadCount > 0
      ? `${chat.id}:${chat.unreadCount}:${chat.lastMessageAt ?? ""}`
      : null;
  // The mark reads the newest of these when it fires.
  const latest = useRef({ chat, unread, isOnScreen });
  useEffect(() => {
    latest.current = { chat, unread, isOnScreen };
  });

  useEffect(() => {
    if (!isOnScreen) {
      clearTimeout(timer.current);
      timer.current = undefined;
      return;
    }
    const isSpent = (state: string) =>
      marked.current?.state === state &&
      marked.current.times >= MARKS_PER_STATE;
    // One scheduled is enough: it marks whatever is newest then.
    if (unread === null || isSpent(unread) || timer.current) return;
    const wait = Math.max(
      READ_DWELL_MS,
      markedAt.current + READ_EVERY_MS - Date.now(),
    );
    timer.current = setTimeout(() => {
      timer.current = undefined;
      const now = latest.current;
      if (!now.isOnScreen || now.unread === null || isSpent(now.unread)) return;
      const state = now.unread;
      marked.current = {
        state,
        times: marked.current?.state === state ? marked.current.times + 1 : 1,
      };
      markedAt.current = Date.now();
      mutate(now.chat, { onError: () => setFailures((count) => count + 1) });
    }, wait);
  }, [isOnScreen, unread, failures, mutate]);

  // The ref is cleared too: in strict mode the effects run twice on the same
  // refs, and a timer id left behind would say that one is still scheduled.
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      timer.current = undefined;
    },
    [],
  );
}

/**
 * "Nova conversa": the chat of a number, found or created by the API. It is
 * known by its id at once (the inbox opens it without a read), and every
 * list on screen takes it in.
 *
 * No hook-level `onError` on purpose: the caller owns the failure, because a
 * refused number belongs under the phone field, not in a toast
 * (`NewChatModal` passes its own `onError` to `mutate`).
 */
export function useStartChat() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ deviceId, phone }: { deviceId: string; phone: string }) =>
      repositories.conversations.startChat(deviceId, phone),
    onSuccess: (chat) => {
      queryClient.setQueryData(queryKeys.conversations.chat(chat.id), chat);
      void refreshInboxChats(queryClient, [chat.id]);
    },
  });
}

/**
 * "Apagar conversa": out of every list at once, then as the API has it, and
 * the dot on the menu counts again. A failure says why and puts it back.
 */
export function useDeleteChat() {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (chatId: string) =>
      repositories.conversations.deleteChat(chatId),
    onMutate: async (chatId) => {
      await queryClient.cancelQueries({
        queryKey: queryKeys.conversations.allChats(),
      });
      removeInboxChat(queryClient, chatId);
    },
    onError: (error) => handleError(error),
    onSettled: (_result, _error, chatId) => {
      void refreshInboxChats(queryClient, [chatId]);
      void queryClient.invalidateQueries({
        queryKey: queryKeys.conversations.summary(),
      });
    },
  });
}
