import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AppError } from "@/core/errors/AppError";
import { newIdempotencyKey } from "@/shared/utils/idempotencyKey";
import { failedSendOf, provesNotSent } from "@/modules/official";
import {
  useChannelSend,
  type ChannelSendArgs,
  type PreviewContent,
} from "@/modules/messaging";
import {
  ChatSendsContext,
  type ChatSendsContextValue,
  type SendChat,
} from "@/modules/conversations/presentation/context/chatSendsContextValue";
import {
  holdChatHead,
  readChatChanges,
  releaseChatHead,
} from "@/modules/conversations/presentation/hooks/chatHeadReads";
import type {
  PendingSend,
  SendRequest,
} from "@/modules/conversations/presentation/utils/pendingSend";

/** Past this, a send with no answer is `unknown` (tried again with the same
 *  key, so it never goes out twice) and the next one goes. */
const SEND_CEILING_MS = 15_000;
/** The newest page is held no longer than this: a slow send must not keep
 *  the conversation still. */
const HOLD_MAX_MS = 4_000;
/** The next send waits this long at most for the read of the one before. */
const RELEASE_WAIT_MS = 3_000;

const TIMED_OUT = Symbol("timedOut");

function withCeiling<T>(
  promise: Promise<T>,
  ms: number,
): Promise<T | typeof TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ceiling = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), ms);
  });
  return Promise.race([promise, ceiling]).finally(() => clearTimeout(timer));
}

const pause = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

const argsOf = (
  { deviceId, id: chatId }: SendChat,
  { idempotencyKey, request }: Pick<PendingSend, "idempotencyKey" | "request">,
): ChannelSendArgs =>
  request.kind === "template"
    ? {
        deviceId,
        template: { to: { chatId }, message: request.message },
        idempotencyKey,
      }
    : {
        deviceId,
        input: {
          to: { chatId },
          message: request.message,
          ...(request.replyToMessageId && {
            replyToMessageId: request.replyToMessageId,
          }),
        },
        idempotencyKey,
      };

type Sends = readonly PendingSend[];

/**
 * What is written in the inbox's conversations, until each chat has it. It
 * lives above the open conversation, so a send on its way, or one that
 * failed, is still there (with its retry) when the user comes back to its
 * chat. Context, not server data: these are rows the API may never have.
 *
 * Each chat sends one at a time, in the order written, each with its row key
 * as its idempotency key. While a request runs, the chat's newest page is
 * held (no longer than `HOLD_MAX_MS`), and the next send waits for the read
 * that ends the hold. A request with no answer in `SEND_CEILING_MS` is
 * `unknown` and the queue goes on; a late answer still settles it.
 *
 * The row says why a send failed: there is no toast. A send that Meta refused
 * or did not answer is a message of the chat already, failed (the API stores
 * every send it takes): its row becomes that message, which says why and
 * offers to send it again.
 */
export function ChatSendsProvider({ children }: PropsWithChildren) {
  const queryClient = useQueryClient();
  const { mutateAsync: post } = useChannelSend();
  const [byChat, setByChat] = useState<ReadonlyMap<string, Sends>>(
    () => new Map(),
  );
  const queues = useRef(new Map<string, Promise<void>>());

  // Read at a click: the callbacks stay the same while the rows change.
  const current = useRef(byChat);
  useEffect(() => {
    current.current = byChat;
  }, [byChat]);

  const changeChat = useCallback(
    (chatId: string, change: (sends: Sends) => Sends) =>
      setByChat((all) => {
        const before = all.get(chatId) ?? [];
        const after = change(before);
        if (after === before) return all;
        const next = new Map(all);
        if (after.length > 0) next.set(chatId, after);
        else next.delete(chatId);
        return next;
      }),
    [],
  );

  /** Changes a row, only while `when` holds for it. */
  const update = useCallback(
    (
      chatId: string,
      key: string,
      changes: Partial<PendingSend>,
      when: (send: PendingSend) => boolean = () => true,
    ) =>
      changeChat(chatId, (sends) =>
        sends.some((one) => one.key === key && when(one))
          ? sends.map((one) =>
              one.key === key && when(one) ? { ...one, ...changes } : one,
            )
          : sends,
      ),
    [changeChat],
  );

  const deliver = useCallback(
    (
      chat: SendChat,
      send: Pick<
        PendingSend,
        "key" | "idempotencyKey" | "request" | "hadUnansweredTry"
      >,
    ) => {
      // A later answer of an earlier try never writes over this one.
      const isThisTry = (one: PendingSend) =>
        one.idempotencyKey === send.idempotencyKey;
      const task = async () => {
        holdChatHead(queryClient, chat.id);
        let isReleased = false;
        const release = () => {
          if (isReleased) return Promise.resolve();
          isReleased = true;
          return releaseChatHead(queryClient, chat.deviceId, chat.id);
        };
        const holdTimer = setTimeout(() => void release(), HOLD_MAX_MS);
        const request = post(argsOf(chat, send));
        try {
          const answer = await withCeiling(request, SEND_CEILING_MS);
          if (answer === TIMED_OUT) {
            update(
              chat.id,
              send.key,
              { phase: "unknown", hadUnansweredTry: true, errorCode: null },
              (one) => isThisTry(one) && one.phase === "posting",
            );
            // A late answer settles it, unless it was tried again meanwhile.
            request.then(
              ({ messageId }) =>
                update(
                  chat.id,
                  send.key,
                  { phase: "accepted", messageId },
                  (one) => isThisTry(one) && one.phase === "unknown",
                ),
              (error: unknown) => {
                const failed = failedSendOf(error);
                if (!failed) return;
                update(
                  chat.id,
                  send.key,
                  { phase: "accepted", messageId: failed.messageId },
                  (one) => isThisTry(one) && one.phase === "unknown",
                );
                // The hold of this try has ended: read the failed message now.
                void readChatChanges(queryClient, chat.deviceId, chat.id, {
                  head: true,
                  older: new Set(),
                });
              },
            );
          } else {
            update(
              chat.id,
              send.key,
              { phase: "accepted", messageId: answer.messageId },
              isThisTry,
            );
          }
        } catch (error) {
          const failed = failedSendOf(error);
          if (failed) {
            // The chat has it, failed: the release below reads it, and the
            // row lives on as that message.
            update(
              chat.id,
              send.key,
              { phase: "accepted", messageId: failed.messageId },
              isThisTry,
            );
            return;
          }
          const isRefused = provesNotSent(error, send.hadUnansweredTry);
          update(
            chat.id,
            send.key,
            {
              phase: isRefused ? "refused" : "unknown",
              hadUnansweredTry: !isRefused,
              errorCode: error instanceof AppError ? error.code : null,
            },
            isThisTry,
          );
        } finally {
          clearTimeout(holdTimer);
          // The next send holds once this read is written: a hold before it
          // would drop it.
          await Promise.race([
            release().catch(() => undefined),
            pause(RELEASE_WAIT_MS),
          ]);
        }
      };
      const previous = queues.current.get(chat.id) ?? Promise.resolve();
      queues.current.set(chat.id, previous.then(task, task));
    },
    [queryClient, post, update],
  );

  const send = useCallback(
    (
      chat: SendChat,
      request: SendRequest,
      preview: PreviewContent,
      localSrc: string | null,
    ) => {
      const key = newIdempotencyKey();
      const pending: PendingSend = {
        key,
        idempotencyKey: key,
        request,
        preview,
        localSrc,
        sentAt: new Date().toISOString(),
        phase: "posting",
        messageId: null,
        hadUnansweredTry: false,
        errorCode: null,
      };
      changeChat(chat.id, (sends) => [...sends, pending]);
      deliver(chat, pending);
    },
    [changeChat, deliver],
  );

  const retry = useCallback(
    (chat: SendChat, key: string) => {
      const failed = current.current
        .get(chat.id)
        ?.find((one) => one.key === key);
      if (!failed) return;
      // The channel did not deliver what the API took: that key is spent, so
      // it goes as a new message, in the same row.
      const isNew = failed.phase === "failed";
      const again: PendingSend = {
        ...failed,
        idempotencyKey: isNew ? newIdempotencyKey() : failed.idempotencyKey,
        phase: "posting",
        messageId: null,
        errorCode: null,
        hadUnansweredTry: isNew ? false : failed.hadUnansweredTry,
      };
      changeChat(chat.id, (sends) =>
        sends.map((one) => (one.key === key ? again : one)),
      );
      deliver(chat, again);
    },
    [changeChat, deliver],
  );

  const discard = useCallback(
    (chatId: string, key: string) =>
      changeChat(chatId, (sends) => sends.filter((one) => one.key !== key)),
    [changeChat],
  );

  const markFailed = useCallback(
    (chatId: string, key: string) =>
      update(
        chatId,
        key,
        { phase: "failed" },
        (one) => one.phase === "accepted",
      ),
    [update],
  );

  const settle = useCallback(
    (chatId: string, keys: ReadonlySet<string>) =>
      changeChat(chatId, (sends) =>
        sends.some((one) => keys.has(one.key))
          ? sends.filter((one) => !keys.has(one.key))
          : sends,
      ),
    [changeChat],
  );

  const value = useMemo<ChatSendsContextValue>(
    () => ({ byChat, send, retry, discard, markFailed, settle }),
    [byChat, send, retry, discard, markFailed, settle],
  );

  return (
    <ChatSendsContext.Provider value={value}>
      {children}
    </ChatSendsContext.Provider>
  );
}
