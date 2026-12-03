import { useCallback, useEffect, useMemo, useState } from "react";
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
 * Its row becomes the stored message as soon as the chat has the id the send
 * answered with, in the same render, and keeps its key (`keyOf`), so it is
 * never missing, never twice, and never mounts again.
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
  const isStored = useCallback(
    (one: PendingSend) =>
      one.messageId !== null && storedIds.has(one.messageId),
    [storedIds],
  );

  // Once the chat has it, the row lives on as the stored message.
  const { settle, markFailed } = store;
  useEffect(() => {
    const stored = sends.filter(isStored);
    if (stored.length === 0) return;
    setSettled((current) => {
      const next = new Map(current);
      for (const one of stored) next.set(one.messageId as string, one.key);
      return next;
    });
    settle(chat.id, new Set(stored.map(({ key }) => key)));
  }, [sends, isStored, settle, chat.id]);

  // What the API took and the chat does not have yet: did the channel fail it?
  const followed = useMemo(
    () =>
      sends.flatMap((one) =>
        one.phase === "accepted" && one.messageId && !isStored(one)
          ? [{ messageId: one.messageId, sentAt: one.sentAt }]
          : [],
      ),
    [sends, isStored],
  );
  const sent = useSentMessages(chat.deviceId, followed);
  useEffect(() => {
    for (const one of sends) {
      if (
        one.phase === "accepted" &&
        one.messageId &&
        sent.get(one.messageId)?.status === "FAILED"
      ) {
        markFailed(chat.id, one.key);
      }
    }
  }, [sends, sent, markFailed, chat.id]);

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
