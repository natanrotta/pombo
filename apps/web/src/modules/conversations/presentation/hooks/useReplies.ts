import { useCallback, useRef, useState } from "react";
import { newIdempotencyKey } from "@/shared/utils/idempotencyKey";
import { useSendMessage, type MessageStatus } from "@/modules/messaging";
import type { ChatRef } from "@/modules/conversations/domain/entities/Conversation";
import { useRefreshChatMessages } from "@/modules/conversations/presentation/hooks/useConversations";

/** A message typed here, from the moment it is sent until it is stored. */
export interface Reply {
  /** Also its idempotency key: however many times it is tried, it goes out
   *  once. */
  id: string;
  text: string;
  sentAt: string;
  /** Null until the API accepts it. */
  messageId: string | null;
  status: MessageStatus;
}

/**
 * The replies of one unofficial conversation. Each one shows up at once, with a clock, and
 * goes to the API in the order it was typed. One the API did not accept stays
 * on screen, to be tried again.
 */
export function useReplies({
  id: chatId,
  deviceId,
  jid,
}: Pick<ChatRef, "id" | "deviceId" | "jid">) {
  // An unofficial chat always has it.
  const chatJid = jid ?? "";
  const { mutateAsync: sendMessage } = useSendMessage();
  const refreshMessages = useRefreshChatMessages(chatId);
  const [replies, setReplies] = useState<Reply[]>([]);
  // One at a time: two requests at once could arrive in the other order.
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  const update = useCallback(
    (id: string, changes: Partial<Reply>) =>
      setReplies((current) =>
        current.map((reply) =>
          reply.id === id ? { ...reply, ...changes } : reply,
        ),
      ),
    [],
  );

  const deliver = useCallback(
    ({ id, text }: Pick<Reply, "id" | "text">) => {
      queueRef.current = queueRef.current.then(async () => {
        try {
          const { messageId, status } = await sendMessage({
            deviceId,
            type: "chat",
            input: { chatJid, text },
            idempotencyKey: id,
          });
          update(id, { messageId, status });
        } catch {
          // The mutation's toast says why.
          update(id, { status: "FAILED" });
        }
      });
    },
    [sendMessage, deviceId, chatJid, update],
  );

  const send = useCallback(
    (text: string) => {
      const reply: Reply = {
        id: newIdempotencyKey(),
        text,
        sentAt: new Date().toISOString(),
        messageId: null,
        status: "PENDING",
      };
      setReplies((current) => [...current, reply]);
      deliver(reply);
    },
    [deliver],
  );

  const retry = useCallback(
    (reply: Reply) => {
      update(reply.id, { status: "PENDING" });
      deliver(reply);
    },
    [update, deliver],
  );

  /** It is stored now. Loads it as a message first, so it does not vanish in
   *  between. */
  const settle = useCallback(
    async (id: string) => {
      await refreshMessages();
      setReplies((current) => current.filter((reply) => reply.id !== id));
    },
    [refreshMessages],
  );

  return { replies, send, retry, settle };
}
