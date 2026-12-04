import { useCallback, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { repositories } from "@/core/di/repositories";
import { useNotify } from "@/shared/hooks/useNotify";
import { newIdempotencyKey } from "@/shared/utils/idempotencyKey";
import { failedSendOf, hadNoAnswer, withOneRetry } from "@/modules/official";
import { actionErrorKey } from "@/modules/conversations/presentation/utils/actionErrors";
import {
  holdChatHead,
  releaseChatHead,
} from "@/modules/conversations/presentation/hooks/chatHeadReads";

interface ResendVariables {
  deviceId: string;
  chatId: string;
  messageId: string;
  key: string;
}

/**
 * Sends a failed message of one conversation again. The API sends it as a new
 * message of the same chat and leaves the failed one as it is, so nothing is
 * drawn here: the newest page is held while it is asked and read once it is
 * answered, and the new message shows as the chat has it (failed too, with
 * its reason, when the channel refused it again).
 *
 * One idempotency key per intent, never the key of the send that failed: a
 * try with no answer is repeated with it (and so is the next ask for the same
 * message), so it never goes out twice; an answer frees it. A message already
 * sent again here offers no second resend.
 */
export function useMessageResend(chat: { id: string; deviceId: string }) {
  const { t } = useTranslation("conversations");
  const { showError } = useNotify();
  const queryClient = useQueryClient();
  const { id: chatId, deviceId } = chat;
  /** The key of an intent whose last try had no answer, by message. */
  const keys = useRef(new Map<string, string>());
  /** Asked and not answered yet: read at a click, before React draws again. */
  const asking = useRef(new Set<string>());
  /** Asked, or sent again: neither offers the resend. */
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set());
  const close = useCallback(
    (messageId: string) =>
      setClosed((current) => new Set(current).add(messageId)),
    [],
  );
  const open = useCallback(
    (messageId: string) =>
      setClosed((current) => {
        if (!current.has(messageId)) return current;
        const next = new Set(current);
        next.delete(messageId);
        return next;
      }),
    [],
  );

  const { mutate } = useMutation({
    // The API stores the new message before it answers: a read of the newest
    // page meanwhile is not written, and the release reads it.
    onMutate: ({ chatId: chatOf }: ResendVariables) =>
      holdChatHead(queryClient, chatOf),
    mutationFn: ({ deviceId: device, messageId, key }: ResendVariables) =>
      withOneRetry(() => repositories.messaging.resend(device, messageId, key)),
    onSuccess: (_sent, { messageId }) => {
      keys.current.delete(messageId);
    },
    onError: (error, { messageId }) => {
      if (!hadNoAnswer(error)) keys.current.delete(messageId);
      // The channel refused it again: the new message is in the chat, failed,
      // and says why. The old one was sent again all the same.
      if (failedSendOf(error)) return;
      open(messageId);
      const wording = actionErrorKey(error);
      if (wording) showError(null, t(wording));
      else showError(error, t("actions.errors.resendFailed"));
    },
    onSettled: (
      _sent,
      _error,
      { deviceId: device, chatId: chatOf, messageId },
    ) => {
      asking.current.delete(messageId);
      void releaseChatHead(queryClient, device, chatOf);
    },
  });

  const resend = useCallback(
    (messageId: string) => {
      if (asking.current.has(messageId)) return;
      asking.current.add(messageId);
      const key = keys.current.get(messageId) ?? newIdempotencyKey();
      keys.current.set(messageId, key);
      close(messageId);
      mutate({ deviceId, chatId, messageId, key });
    },
    [deviceId, chatId, mutate, close],
  );

  return {
    resend,
    /** Whether a failed message still offers to be sent again. */
    canResend: useCallback(
      (messageId: string) => !closed.has(messageId),
      [closed],
    ),
  };
}
