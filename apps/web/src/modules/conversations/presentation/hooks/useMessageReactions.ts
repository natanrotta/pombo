import { useCallback, useEffect, useRef } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { repositories } from "@/core/di/repositories";
import { sameEmoji } from "@/shared/components/chat/sameEmoji";
import { useNotify } from "@/shared/hooks/useNotify";
import { newIdempotencyKey } from "@/shared/utils/idempotencyKey";
import { withOneRetry } from "@/modules/official";
import { actionErrorKey } from "@/modules/conversations/presentation/utils/actionErrors";
import { ourReaction } from "@/modules/conversations/presentation/utils/messageActions";
import {
  useQueuedOverlays,
  type QueuedOverlay,
} from "@/modules/conversations/presentation/hooks/useQueuedOverlays";
import type { ChatMessage } from "@/modules/conversations/domain/entities/Conversation";

/** Ours, as chosen here, until the conversation says the same. */
interface ChosenReaction extends QueuedOverlay {
  /** `""`: taken back. */
  emoji: string;
}

interface ReactVariables {
  deviceId: string;
  messageId: string;
  emoji: string;
  key: string;
}

/**
 * Our reactions in one conversation, shown at once. Picking one adds it,
 * another changes it, and the same one takes it back (`""`). What was chosen
 * takes the place of ours in the bubble (`withOurReaction`), so it is never
 * counted twice, until the conversation (re-read on the live
 * `message.reaction`) says the same. A refusal, or a reaction the channel did
 * not deliver, puts back what the conversation says and tells why.
 */
export function useMessageReactions(
  deviceId: string,
  messages: readonly ChatMessage[],
) {
  const { t } = useTranslation("conversations");
  const { showError } = useNotify();
  const onFailed = useCallback(
    () => showError(null, t("actions.errors.reactionNotDelivered")),
    [showError, t],
  );
  const { overlays, start, accept, finish, hasEarlier } =
    useQueuedOverlays<ChosenReaction>(deviceId, onFailed);
  const current = useRef(overlays);
  useEffect(() => {
    current.current = overlays;
  }, [overlays]);

  const { mutate } = useMutation({
    mutationFn: ({ deviceId: device, messageId, emoji, key }: ReactVariables) =>
      // The same key on the second try: it is never queued twice.
      withOneRetry(() =>
        repositories.conversations.react(device, messageId, emoji, key),
      ),
    onSuccess: (queued, { messageId, key }) =>
      accept(messageId, key, queued.messageId),
    onError: (error, { messageId, key }) => {
      finish(messageId, key);
      const wording = actionErrorKey(error);
      if (wording) showError(null, t(wording));
      else showError(error, t("actions.errors.reactFailed"));
    },
  });

  const react = useCallback(
    (message: ChatMessage, emoji: string) => {
      const mine =
        current.current.get(message.id)?.emoji ?? ourReaction(message);
      const next = sameEmoji(mine, emoji) ? "" : emoji;
      const key = newIdempotencyKey();
      start(message.id, {
        emoji: next,
        key,
        sentAt: new Date().toISOString(),
        queuedId: null,
        acceptedAt: null,
      });
      mutate({ deviceId, messageId: message.id, emoji: next, key });
    },
    [deviceId, mutate, start],
  );

  // The conversation says the same now: it is the truth again. Not while an
  // earlier choice is still on its way, nor on the read that was there then:
  // the conversation shows that earlier one next (a reaction taken back before
  // it went out would flash back). A read after it is done settles it.
  const readWithEarlier = useRef(new Map<string, readonly ChatMessage[]>());
  useEffect(() => {
    const waiting = readWithEarlier.current;
    for (const messageId of waiting.keys()) {
      if (!overlays.has(messageId)) waiting.delete(messageId);
    }
    if (overlays.size === 0) return;
    const byId = new Map(messages.map((message) => [message.id, message]));
    for (const [messageId, one] of overlays) {
      if (one.queuedId === null) continue;
      const message = byId.get(messageId);
      if (!message) {
        finish(messageId, one.key);
        continue;
      }
      if (hasEarlier(messageId, one.key)) {
        waiting.set(messageId, messages);
        continue;
      }
      if (waiting.get(messageId) === messages) continue;
      waiting.delete(messageId);
      if (sameEmoji(ourReaction(message), one.emoji)) {
        finish(messageId, one.key);
      }
    }
  }, [overlays, messages, finish, hasEarlier]);

  return {
    /** Ours as chosen here (`""`: taken back); `undefined` when the
     *  conversation already says it. */
    chosenOf: useCallback(
      (messageId: string) => overlays.get(messageId)?.emoji,
      [overlays],
    ),
    react,
  };
}
