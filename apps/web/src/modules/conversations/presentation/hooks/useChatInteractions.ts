import { useEffect, useMemo, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/core/query/queryKeys";
import { useLiveEvents } from "@/shared/hooks/useLiveEvents";
import {
  useInstagramInteractions,
  type InstagramInteraction,
} from "@/modules/instagram";
import type {
  Chat,
  ChatMessage,
} from "@/modules/conversations/domain/entities/Conversation";

/** The kinds of message that carry a comment or a mention to answer. */
const INTERACTION_TYPES = new Set<ChatMessage["type"]>(["comment", "mention"]);
/** Events come in bursts (a message, then its status): one read for all. */
const LIVE_BATCH_MS = 300;

/** The interaction a message shows, when somebody else wrote it. */
export const interactionIdOf = (message: ChatMessage): string | null => {
  const id = message.content?.instagram?.post?.interactionId;
  return id && !message.fromMe && INTERACTION_TYPES.has(message.type)
    ? id
    : null;
};

/**
 * What can still be done about the comments and mentions of an Instagram
 * conversation, for the messages loaded. Read again when a message of the
 * chat comes or changes (an answer is a message too), so the allowance of a
 * private answer and the answers' states follow the conversation.
 */
export function useChatInteractions(
  chat: Pick<Chat, "id" | "deviceId" | "type">,
  messages: readonly ChatMessage[],
) {
  const queryClient = useQueryClient();
  const isInstagram = chat.type === "INSTAGRAM";
  const ids = useMemo(
    () =>
      isInstagram
        ? messages.flatMap((message) => {
            const id = interactionIdOf(message);
            return id ? [id] : [];
          })
        : [],
    [isInstagram, messages],
  );
  const byId = useInstagramInteractions(chat.deviceId, ids);

  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  useLiveEvents({
    onEvent: ({ type, chatId }) => {
      if (
        !isInstagram ||
        chatId !== chat.id ||
        !type.startsWith("message.") ||
        timer.current !== undefined
      ) {
        return;
      }
      timer.current = setTimeout(() => {
        timer.current = undefined;
        void queryClient.invalidateQueries({
          queryKey: queryKeys.instagram.allInteractions(),
        });
      }, LIVE_BATCH_MS);
    },
  });

  /** In the order of the conversation, oldest first. */
  const ordered = useMemo(
    (): InstagramInteraction[] =>
      [...new Set(ids)].flatMap((id) => {
        const one = byId.get(id);
        return one ? [one] : [];
      }),
    [ids, byId],
  );

  return { byId, ordered };
}
