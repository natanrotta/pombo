import { useCallback, useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import { STALE_TIMES } from "@/core/query/staleTimes";
import { useLiveEvents } from "@/shared/hooks/useLiveEvents";
import {
  clearInboxUnread,
  refreshInboxChats,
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

/** Sends the read receipts of a conversation. It runs by itself while the
 *  conversation is on screen (`useAutoMarkRead`), so a failure says nothing:
 *  it is tried again when the conversation changes or opens again. */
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

/**
 * Marks the conversation as read while its newest messages are on screen:
 * once they have been there a moment (`READ_DWELL_MS`), and again for what
 * comes after, no more often than `READ_EVERY_MS` (the newest unread is marked
 * then). A page in another tab, minimized, or scrolled up to older messages
 * reads nothing. A mark that fails is tried again on the next change.
 */
export function useAutoMarkRead(
  chat: Pick<
    Chat,
    "id" | "deviceId" | "type" | "jid" | "unreadCount" | "lastMessageAt"
  >,
  isOnScreen: boolean,
) {
  const { mutate } = useMarkChatRead();
  /** What was unread when it was marked: the same unread is marked once. */
  const marked = useRef<string | null>(null);
  const markedAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const unread =
    chat.unreadCount > 0 ? `${chat.id}:${chat.lastMessageAt ?? ""}` : null;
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
    // One scheduled is enough: it marks whatever is newest then.
    if (unread === null || marked.current === unread || timer.current) return;
    const wait = Math.max(
      READ_DWELL_MS,
      markedAt.current + READ_EVERY_MS - Date.now(),
    );
    timer.current = setTimeout(() => {
      timer.current = undefined;
      const now = latest.current;
      if (!now.isOnScreen || now.unread === null) return;
      if (marked.current === now.unread) return;
      const mark = now.unread;
      marked.current = mark;
      markedAt.current = Date.now();
      mutate(now.chat, {
        onError: () => {
          if (marked.current === mark) marked.current = null;
        },
      });
    }, wait);
  }, [isOnScreen, unread, mutate]);

  useEffect(() => () => clearTimeout(timer.current), []);
}
