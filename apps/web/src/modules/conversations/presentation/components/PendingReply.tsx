import { useEffect } from "react";
import { Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useMessageStatus } from "@/modules/messaging";
import { MessageBubbleFrame } from "@/modules/conversations/presentation/components/MessageBubbleFrame";
import type { MessageStatus } from "@/modules/messaging";

/** WhatsApp has it, so the conversation has it too. */
const SENT = new Set<MessageStatus>(["SERVER_ACK", "DELIVERY_ACK", "READ"]);
/** A mark alone does not say enough about these. */
const NEEDS_ATTENTION = new Set<MessageStatus>(["HELD", "UNCERTAIN", "FAILED"]);

export interface Reply {
  messageId: string;
  status: MessageStatus;
  text: string;
  sentAt: string;
}

interface PendingReplyProps {
  reply: Reply;
  isGroup: boolean;
  onSent: (messageId: string) => void;
}

/** A reply on its way. It stays on screen if it fails. */
export function PendingReply({ reply, isGroup, onSent }: PendingReplyProps) {
  const { t } = useTranslation("sandbox");
  const { data } = useMessageStatus(reply.messageId, true);
  const status = data?.status ?? reply.status;
  const reason = data?.failureReason;
  const isSent = SENT.has(status);

  useEffect(() => {
    if (isSent) onSent(reply.messageId);
  }, [isSent, reply.messageId, onSent]);

  return (
    <MessageBubbleFrame
      fromMe
      sentAt={reply.sentAt}
      status={status}
      isGroup={isGroup}
      dataCy="pending-reply"
    >
      <Text
        fontSize="sm"
        color="text.primary"
        whiteSpace="pre-wrap"
        wordBreak="break-word"
      >
        {reply.text}
      </Text>
      {NEEDS_ATTENTION.has(status) && (
        // The mark below already has this name for screen readers.
        <Text
          aria-hidden="true"
          textStyle="caption"
          fontWeight="600"
          color="text.secondary"
        >
          {t(`status.${status}`)}
        </Text>
      )}
      {reason && (
        <Text textStyle="caption" color="text.muted">
          {t(`failure.${reason}`, { defaultValue: reason })}
        </Text>
      )}
    </MessageBubbleFrame>
  );
}
