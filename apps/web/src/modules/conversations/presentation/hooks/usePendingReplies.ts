import { useCallback, useRef, useState } from "react";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { newIdempotencyKey } from "@/shared/utils/idempotencyKey";
import { provesNotSent } from "@/modules/official";
import {
  useCancelChatMessages,
  useRefreshChatMessages,
} from "@/modules/conversations/presentation/hooks/useConversations";

/** A message written here, until the same message comes from the API. */
export interface PendingReply<Content> {
  /** Also its idempotency key: however many times it is tried, it goes out
   *  once. */
  id: string;
  content: Content;
  sentAt: string;
  /** `unknown`: there was no answer, so it may have been sent. */
  phase: "waiting" | "posting" | "accepted" | "refused" | "unknown";
  /** The id of the stored message. Null until the API accepts it. */
  messageId: string | null;
  /** It was refused because only a template can be sent now. */
  isWindowClosed: boolean;
  /** A try had no answer. From then on, few refusals prove that it was not
   *  sent. */
  hadUnansweredTry: boolean;
}

/** Sends one reply with its idempotency key, and resolves to the id of the
 *  stored message. */
export type DeliverReply<Content> = (
  content: Content,
  idempotencyKey: string,
) => Promise<string>;

/**
 * The replies of one conversation of Meta's APIs (official or Instagram). Each
 * one shows up at once and goes to the API in the order it was written.
 *
 * The API stores a message before it answers, and only its answer has the id of
 * that message. A load in between would show it twice, so the loads stop during
 * a request (`isPosting`). After the answer, whoever renders hides a reply as
 * soon as a stored message has its `messageId`, in the same render. So it is
 * never missing and never twice.
 */
export function usePendingReplies<Content>(
  chatId: string,
  deliverReply: DeliverReply<Content>,
) {
  const refreshMessages = useRefreshChatMessages(chatId);
  const cancelMessages = useCancelChatMessages(chatId);
  const [replies, setReplies] = useState<PendingReply<Content>[]>([]);
  // One at a time: two requests at once could arrive in the other order.
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  const update = useCallback(
    (id: string, changes: Partial<PendingReply<Content>>) =>
      setReplies((current) =>
        current.map((reply) =>
          reply.id === id ? { ...reply, ...changes } : reply,
        ),
      ),
    [],
  );

  const deliver = useCallback(
    ({
      id,
      content,
      hadUnansweredTry,
    }: Pick<PendingReply<Content>, "id" | "content" | "hadUnansweredTry">) => {
      queueRef.current = queueRef.current.then(async () => {
        update(id, { phase: "posting", isWindowClosed: false });
        // It only avoids a flicker: the send does not depend on it.
        await cancelMessages().catch(() => undefined);
        try {
          const messageId = await deliverReply(content, id);
          update(id, { phase: "accepted", messageId });
        } catch (error) {
          // The mutation's toast says why.
          const isRefused = provesNotSent(error, hadUnansweredTry);
          update(id, {
            phase: isRefused ? "refused" : "unknown",
            hadUnansweredTry: !isRefused,
            isWindowClosed:
              error instanceof AppError &&
              error.code === ErrorCodes.WINDOW_CLOSED,
          });
        }
        // Also after a refusal: the window may have just closed.
        void refreshMessages();
      });
    },
    [deliverReply, cancelMessages, refreshMessages, update],
  );

  const send = useCallback(
    (content: Content) => {
      const reply: PendingReply<Content> = {
        id: newIdempotencyKey(),
        content,
        sentAt: new Date().toISOString(),
        phase: "waiting",
        messageId: null,
        isWindowClosed: false,
        hadUnansweredTry: false,
      };
      setReplies((current) => [...current, reply]);
      deliver(reply);
    },
    [deliver],
  );

  const retry = useCallback(
    (reply: PendingReply<Content>) => {
      update(reply.id, { phase: "waiting" });
      deliver(reply);
    },
    [update, deliver],
  );

  const discard = useCallback(
    (id: string) =>
      setReplies((current) => current.filter((reply) => reply.id !== id)),
    [],
  );

  /** For good, so that one does not come back when its message is too old to
   *  be loaded. */
  const forgetStored = useCallback(
    (storedIds: ReadonlySet<string>) =>
      setReplies((current) => {
        const rest = current.filter(
          ({ messageId }) => messageId === null || !storedIds.has(messageId),
        );
        return rest.length === current.length ? current : rest;
      }),
    [],
  );

  return {
    replies,
    isPosting: replies.some(({ phase }) => phase === "posting"),
    send,
    retry,
    discard,
    forgetStored,
  };
}
