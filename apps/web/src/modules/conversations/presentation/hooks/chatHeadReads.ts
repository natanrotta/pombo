import type { QueryClient } from "@tanstack/react-query";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import {
  inTurn,
  onceMore,
  untilIdle,
} from "@/modules/conversations/presentation/hooks/queryTurns";
import {
  mergeHead,
  patchMessage,
  trimMessages,
  type MessagesCache,
} from "@/modules/conversations/presentation/utils/messageCache";

/*
 * How the cached conversation of a chat is read again, and held while a send
 * is on its way. These are plain functions of the query client, not of a
 * mounted conversation: a send outlives the screen it was written on (the
 * user opens another chat), and its hold and release go on without it.
 */

export interface Changes {
  /** The newest page must be read again. */
  head: boolean;
  /** Messages below the newest page that changed. */
  older: Set<string>;
}

interface Hold {
  count: number;
  /** Bumped by each hold: a read that started before it is not written. */
  epoch: number;
}

/** By cache, then by chat: a hold belongs to the cache it keeps still. A
 *  hold always ends (`releaseChatHead`), so a count goes back to 0; an entry
 *  is two numbers, kept as long as its cache. */
const holdsByCache = new WeakMap<QueryClient, Map<string, Hold>>();

function holdsOf(queryClient: QueryClient): Map<string, Hold> {
  let holds = holdsByCache.get(queryClient);
  if (!holds) {
    holds = new Map();
    holdsByCache.set(queryClient, holds);
  }
  return holds;
}

const holdOf = (queryClient: QueryClient, chatId: string): Hold =>
  holdsOf(queryClient).get(chatId) ?? { count: 0, epoch: 0 };

/** The conversation is loaded again from its newest page only: older pages
 *  come back as the user scrolls up. */
export function loadChatAgain(queryClient: QueryClient, chatId: string) {
  const queryKey = queryKeys.conversations.messages(chatId);
  queryClient.setQueryData<MessagesCache>(
    queryKey,
    (data) => data && trimMessages(data),
  );
  return queryClient.invalidateQueries({ queryKey, exact: true });
}

/**
 * Reads what changed and writes it into the cache, in turn with the other
 * reads of this conversation and never under a load of a page. A read that
 * fails is tried once more; if it fails again, or waited too long for a load,
 * the conversation is loaded again, so a change is never lost in silence (a
 * conversation that is gone shows its error that way).
 *
 * While a send holds the chat, the newest page is not read: its release reads
 * it.
 */
export function readChatChanges(
  queryClient: QueryClient,
  deviceId: string,
  chatId: string,
  changes: Changes,
): Promise<void> {
  const { count, epoch } = holdOf(queryClient, chatId);
  const asked = count > 0 ? { head: false, older: changes.older } : changes;
  if (!asked.head && asked.older.size === 0) return Promise.resolve();
  const canWrite = () => {
    const now = holdOf(queryClient, chatId);
    return now.count === 0 && now.epoch === epoch;
  };

  const queryKey = queryKeys.conversations.messages(chatId);
  const query = queryClient.getQueryCache().find({ queryKey, exact: true });
  if (!query?.state.data) return Promise.resolve();
  const loadAgain = () => void loadChatAgain(queryClient, chatId);
  return inTurn(query, async () => {
    try {
      if (asked.head) {
        const head = await onceMore(() =>
          repositories.conversations.listMessages(deviceId, chatId, null),
        );
        const receivedAt = Date.now();
        if (!(await untilIdle(queryClient, query))) return loadAgain();
        // Held meanwhile: the release reads it again.
        if (!canWrite()) return;
        queryClient.setQueryData<MessagesCache>(queryKey, (data) =>
          mergeHead(data, { ...head, receivedAt }),
        );
      }
      for (const messageId of asked.older) {
        const message = await onceMore(() =>
          repositories.conversations.findMessage(deviceId, chatId, messageId),
        );
        if (!(await untilIdle(queryClient, query))) return loadAgain();
        queryClient.setQueryData<MessagesCache>(
          queryKey,
          (data) => data && patchMessage(data, messageId, message),
        );
      }
    } catch {
      loadAgain();
    }
  });
}

/**
 * A send is on its way: the API may store the message before it answers, and
 * only the answer tells which message it is. A newest page read meanwhile
 * would show it twice, so none is written until the release. A load of the
 * newest page already on its way is cancelled (an older page cannot have it).
 */
export function holdChatHead(queryClient: QueryClient, chatId: string) {
  const { count, epoch } = holdOf(queryClient, chatId);
  holdsOf(queryClient).set(chatId, { count: count + 1, epoch: epoch + 1 });
  const queryKey = queryKeys.conversations.messages(chatId);
  const loading = queryClient.getQueryCache().find({ queryKey, exact: true });
  const isLoadingOlder = Boolean(
    (loading?.state.fetchMeta as { fetchMore?: unknown } | null)?.fetchMore,
  );
  if (
    loading?.state.data &&
    loading.state.fetchStatus === "fetching" &&
    !isLoadingOlder
  ) {
    void queryClient.cancelQueries({ queryKey, exact: true });
  }
}

/** Ends a hold. The last one reads the newest page: the answer may have come
 *  before any event. */
export function releaseChatHead(
  queryClient: QueryClient,
  deviceId: string,
  chatId: string,
): Promise<void> {
  const { count, epoch } = holdOf(queryClient, chatId);
  const holds = holdsOf(queryClient);
  if (count > 1) {
    holds.set(chatId, { count: count - 1, epoch });
    return Promise.resolve();
  }
  // The epoch stays: a read from before this hold must still not be written.
  holds.set(chatId, { count: 0, epoch });
  return readChatChanges(queryClient, deviceId, chatId, {
    head: true,
    older: new Set(),
  });
}
