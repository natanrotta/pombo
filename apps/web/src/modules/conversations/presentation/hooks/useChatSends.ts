import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/core/query/queryKeys";
import { useSentMessages, type PreviewContent } from "@/modules/messaging";
import { useChatSendsStore } from "@/modules/conversations/presentation/context/useChatSendsStore";
import type {
  PendingSend,
  SendRequest,
} from "@/modules/conversations/presentation/utils/pendingSend";
import type {
  Chat,
  ChatMessage,
} from "@/modules/conversations/domain/entities/Conversation";

const NO_SENDS: readonly PendingSend[] = [];

/**
 * What is written in one conversation, sent optimistically: each message shows
 * at once with a clock and goes out in the order it was written, with its row
 * key as its idempotency key (`ChatSendsProvider`, which keeps the rows while
 * another chat is open).
 *
 * Its row becomes the stored message as soon as the chat has it, in the same
 * render, and keeps its key (`keyOf`), so it is never missing, never twice,
 * and never mounts again. The chat has it under the id the send answered with
 * (official channels) or under the one the API tells for it
 * (`storedMessageId`: the QR code stores it with an id of its own).
 *
 * A send that was refused, or had no answer, is tried again with the same key,
 * so it never goes out twice. One the API took and the channel did not deliver
 * before the chat had it (the QR code stores a message only once WhatsApp takes
 * it) is followed until it fails, and is tried again as a new message.
 */
export function useChatSends(
  chat: Pick<Chat, "id" | "deviceId">,
  messages: readonly ChatMessage[],
) {
  const store = useChatSendsStore();
  const sends = store.byChat.get(chat.id) ?? NO_SENDS;
  /** The stored messages that were sent here, by id: the key of their row. */
  const [settled, setSettled] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );

  const storedIds = useMemo(
    () => new Set(messages.map(({ id }) => id)),
    [messages],
  );

  // What the API took and the chat does not have under that id: on the QR
  // code the chat stores it under an id of its own (`storedMessageId`), and
  // the channel may also fail it.
  const followed = useMemo(
    () =>
      sends.flatMap((one) =>
        one.phase === "accepted" &&
        one.messageId &&
        !storedIds.has(one.messageId)
          ? [{ messageId: one.messageId, sentAt: one.sentAt }]
          : [],
      ),
    [sends, storedIds],
  );
  const sent = useSentMessages(chat.deviceId, followed);
  /** The id the chat has the send under, once it has it: the send's own (the
   *  official channels), or the stored one the API told (the QR code). */
  const storedIdOf = useCallback(
    (one: PendingSend): string | null => {
      if (one.messageId === null) return null;
      if (storedIds.has(one.messageId)) return one.messageId;
      const stored = sent.get(one.messageId)?.storedMessageId ?? null;
      return stored !== null && storedIds.has(stored) ? stored : null;
    },
    [storedIds, sent],
  );
  const isStored = useCallback(
    (one: PendingSend) => storedIdOf(one) !== null,
    [storedIdOf],
  );

  // A new message of ours in the chat may be one of these: ask now, not at
  // the next poll, so it never shows twice in between.
  const queryClient = useQueryClient();
  const ownIds = useMemo(
    () =>
      messages
        .filter(({ fromMe }) => fromMe)
        .map(({ id }) => id)
        .join(","),
    [messages],
  );
  const followedIds = followed.map(({ messageId }) => messageId).join(",");
  useEffect(() => {
    if (followedIds === "") return;
    for (const messageId of followedIds.split(",")) {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.messaging.sentMessage(chat.deviceId, messageId),
      });
    }
  }, [ownIds, followedIds, queryClient, chat.deviceId]);

  // Once the chat has it, the row lives on as the stored message.
  const { settle, markFailed } = store;
  useEffect(() => {
    const stored = sends.flatMap((one) => {
      const id = storedIdOf(one);
      return id === null ? [] : [{ id, key: one.key }];
    });
    if (stored.length === 0) return;
    setSettled((current) => {
      const next = new Map(current);
      for (const { id, key } of stored) next.set(id, key);
      return next;
    });
    settle(chat.id, new Set(stored.map(({ key }) => key)));
  }, [sends, storedIdOf, settle, chat.id]);

  useEffect(() => {
    for (const one of sends) {
      if (
        one.phase === "accepted" &&
        one.messageId &&
        !isStored(one) &&
        sent.get(one.messageId)?.status === "FAILED"
      ) {
        markFailed(chat.id, one.key);
      }
    }
  }, [sends, sent, isStored, markFailed, chat.id]);

  const pendingByMessageId = useMemo(
    () =>
      new Map(
        sends.flatMap((one) =>
          one.messageId ? [[one.messageId, one.key] as const] : [],
        ),
      ),
    [sends],
  );
  const keyOf = useCallback(
    (message: Pick<ChatMessage, "id">) =>
      pendingByMessageId.get(message.id) ??
      settled.get(message.id) ??
      message.id,
    [pendingByMessageId, settled],
  );

  const { send: sendIn, retry: retryIn, discard: discardIn } = store;
  const { id: chatId, deviceId } = chat;
  const send = useCallback(
    (request: SendRequest, preview: PreviewContent, localSrc: string | null) =>
      sendIn({ id: chatId, deviceId }, request, preview, localSrc),
    [sendIn, chatId, deviceId],
  );
  const retry = useCallback(
    (key: string) => retryIn({ id: chatId, deviceId }, key),
    [retryIn, chatId, deviceId],
  );
  const discard = useCallback(
    (key: string) => discardIn(chatId, key),
    [discardIn, chatId],
  );

  return {
    /** The rows the chat does not have yet, in the order they were written. */
    pending: useMemo(
      () => sends.filter((one) => !isStored(one)),
      [sends, isStored],
    ),
    /** The key of a stored message's row. */
    keyOf,
    send,
    retry,
    discard,
  };
}
