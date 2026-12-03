import { useCallback, useEffect, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import { useNotify } from "@/shared/hooks/useNotify";
import { newIdempotencyKey } from "@/shared/utils/idempotencyKey";
import { hadNoAnswer, withOneRetry } from "@/modules/official";
import { actionErrorKey } from "@/modules/conversations/presentation/utils/actionErrors";
import {
  patchMessage,
  type MessagesCache,
} from "@/modules/conversations/presentation/utils/messageCache";
import {
  holdChatHead,
  releaseChatHead,
} from "@/modules/conversations/presentation/hooks/chatHeadReads";
import {
  useQueuedOverlays,
  type QueuedOverlay,
} from "@/modules/conversations/presentation/hooks/useQueuedOverlays";
import type {
  ChatMessage,
  DeleteScope,
} from "@/modules/conversations/domain/entities/Conversation";

interface Deleting extends QueuedOverlay {
  scope: DeleteScope;
}

interface DeleteVariables {
  deviceId: string;
  chatId: string;
  message: ChatMessage;
  scope: DeleteScope;
  key: string;
}

/** A message deleted for me, as the API keeps it: its place, nothing of what
 *  it said or carried (D9). */
const deletedForMe = (message: ChatMessage, at: string): ChatMessage => ({
  ...message,
  content: {},
  media: null,
  reactions: [],
  deletedAt: at,
  deletedScope: "me",
});

/** The message as the cache has it now, else as it was asked about. */
const cachedRow = (data: MessagesCache, message: ChatMessage) =>
  data.pages
    .flatMap((page) => page.messages)
    .find(({ id }) => id === message.id) ?? message;

/**
 * Deletes messages of one conversation (D4, D9). For me it is done at once:
 * the bubble becomes the deleted one. For everyone (WhatsApp by QR code, ours,
 * within 60 h) the API queues it like a send (`202`): the bubble is marked as
 * being deleted until the live `message.updated` shows it deleted, and a
 * delete the channel did not do is said.
 *
 * One idempotency key per intent: a try with no answer is repeated with it
 * (and so is the next ask for the same message), so it is never done twice;
 * a refusal, or an answer, frees it.
 */
export function useMessageDelete(
  chat: { id: string; deviceId: string },
  messages: readonly ChatMessage[],
) {
  const { t } = useTranslation("conversations");
  const { showError, showSuccess } = useNotify();
  const queryClient = useQueryClient();
  const onFailed = useCallback(
    () => showError(null, t("actions.errors.notDeleted")),
    [showError, t],
  );
  const { id: chatId, deviceId } = chat;
  const { overlays, start, accept, finish } = useQueuedOverlays<Deleting>(
    deviceId,
    onFailed,
  );
  /** The key of an intent whose last try had no answer, by message. */
  const keys = useRef(new Map<string, string>());

  const { mutate } = useMutation({
    // For me, the newest page is held while it is asked: a read of it already
    // on its way would bring back what it said over the deleted one. Its
    // release reads it again, deleted.
    onMutate: ({ chatId: chatOf, scope }: DeleteVariables) => {
      if (scope === "me") holdChatHead(queryClient, chatOf);
    },
    mutationFn: ({ deviceId: device, message, scope, key }: DeleteVariables) =>
      withOneRetry(() =>
        repositories.conversations.deleteMessage(
          device,
          message.id,
          scope,
          key,
        ),
      ),
    onSuccess: (queued, { chatId: chatOf, message, key }) => {
      keys.current.delete(message.id);
      if (queued) {
        accept(message.id, key, queued.messageId);
        return;
      }
      const at = new Date().toISOString();
      queryClient.setQueryData<MessagesCache>(
        queryKeys.conversations.messages(chatOf),
        (data) =>
          data &&
          patchMessage(
            data,
            message.id,
            deletedForMe(cachedRow(data, message), at),
          ),
      );
      finish(message.id, key);
      showSuccess(t("actions.deleted"));
    },
    onError: (error, { message, key }) => {
      if (!hadNoAnswer(error)) keys.current.delete(message.id);
      finish(message.id, key);
      const wording = actionErrorKey(error);
      if (wording) showError(null, t(wording));
      else showError(error, t("actions.errors.deleteFailed"));
    },
    onSettled: (
      _result,
      _error,
      { deviceId: device, chatId: chatOf, scope },
    ) => {
      if (scope === "me") void releaseChatHead(queryClient, device, chatOf);
    },
  });

  const remove = useCallback(
    (message: ChatMessage, scope: DeleteScope) => {
      const key = keys.current.get(message.id) ?? newIdempotencyKey();
      keys.current.set(message.id, key);
      start(message.id, {
        scope,
        key,
        sentAt: new Date().toISOString(),
        queuedId: null,
        acceptedAt: null,
      });
      mutate({ deviceId, chatId, message, scope, key });
    },
    [deviceId, chatId, mutate, start],
  );

  // Deleted for everyone now, as the conversation shows.
  useEffect(() => {
    if (overlays.size === 0) return;
    const byId = new Map(messages.map((message) => [message.id, message]));
    for (const [messageId, one] of overlays) {
      if (one.queuedId === null) continue;
      const message = byId.get(messageId);
      if (!message) finish(messageId, one.key);
      else if (message.deletedAt !== null) {
        finish(messageId, one.key);
        showSuccess(t("actions.deleted"));
      }
    }
  }, [overlays, messages, finish, showSuccess, t]);

  return {
    /** Being deleted: asked, and not shown deleted yet. */
    isDeleting: useCallback(
      (messageId: string) => overlays.has(messageId),
      [overlays],
    ),
    remove,
  };
}
