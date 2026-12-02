import { useCallback } from "react";
import { useSendOfficialMessage } from "@/modules/official";
import type { ChatRef } from "@/modules/conversations/domain/entities/Conversation";
import {
  usePendingReplies,
  type PendingReply,
} from "@/modules/conversations/presentation/hooks/usePendingReplies";
import {
  toOfficialContent,
  type ReplyContent,
} from "@/modules/conversations/presentation/utils/replyContent";

/** A message written in an official chat, until it comes from the API. */
export type OfficialReply = PendingReply<ReplyContent>;

/** The replies of one official conversation (see `usePendingReplies`). */
export function useOfficialReplies({
  id: chatId,
  deviceId,
}: Pick<ChatRef, "id" | "deviceId">) {
  const { mutateAsync: sendMessage } = useSendOfficialMessage();
  const deliver = useCallback(
    async (content: ReplyContent, idempotencyKey: string) => {
      const { messageId } = await sendMessage({
        deviceId,
        input: { to: { chatId }, message: toOfficialContent(content) },
        idempotencyKey,
      });
      return messageId;
    },
    [sendMessage, deviceId, chatId],
  );
  return usePendingReplies(chatId, deliver);
}
