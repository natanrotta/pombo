import { useCallback } from "react";
import { useSendInstagramMessage } from "@/modules/instagram";
import type { ChatRef } from "@/modules/conversations/domain/entities/Conversation";
import {
  usePendingReplies,
  type PendingReply,
} from "@/modules/conversations/presentation/hooks/usePendingReplies";
import {
  toInstagramContent,
  type InstagramReplyContent,
} from "@/modules/conversations/presentation/utils/instagramReplyContent";

/** A message written in an Instagram chat, until it comes from the API. */
export type InstagramReply = PendingReply<InstagramReplyContent>;

/** The replies of one Instagram conversation (see `usePendingReplies`). */
export function useInstagramReplies({
  id: chatId,
  deviceId,
}: Pick<ChatRef, "id" | "deviceId">) {
  const { mutateAsync: sendMessage } = useSendInstagramMessage();
  const deliver = useCallback(
    async (content: InstagramReplyContent, idempotencyKey: string) => {
      const { messageId } = await sendMessage({
        deviceId,
        input: { chatId, message: toInstagramContent(content) },
        idempotencyKey,
      });
      return messageId;
    },
    [sendMessage, deviceId, chatId],
  );
  return usePendingReplies(chatId, deliver);
}
