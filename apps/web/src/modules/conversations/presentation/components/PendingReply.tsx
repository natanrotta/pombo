import { useEffect } from "react";
import { Button, Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useMessageStatus } from "@/modules/messaging";
import type { MessageStatus } from "@/modules/messaging";
import { MessageBubbleFrame } from "@/modules/conversations/presentation/components/MessageBubbleFrame";
import { MessageText } from "@/modules/conversations/presentation/components/MessageText";
import type { Reply } from "@/modules/conversations/presentation/hooks/useReplies";

/** WhatsApp has it, so the conversation has it too. */
const SENT = new Set<MessageStatus>(["SERVER_ACK", "DELIVERY_ACK", "READ"]);
/** A mark alone does not say enough about these. */
const NEEDS_ATTENTION = new Set<MessageStatus>(["HELD", "UNCERTAIN", "FAILED"]);

interface PendingReplyProps {
  reply: Reply;
  isGroup: boolean;
  onSent: (id: string) => void;
  onRetry: (reply: Reply) => void;
}

/** A reply on its way. It stays on screen if it fails. */
export function PendingReply({
  reply,
  isGroup,
  onSent,
  onRetry,
}: PendingReplyProps) {
  const { t } = useTranslation("conversations");
  const { t: tSandbox } = useTranslation("sandbox");
  const { data } = useMessageStatus(reply.messageId, reply.messageId !== null);
  const status = data?.status ?? reply.status;
  const reason = data?.failureReason;
  const isSent = SENT.has(status);
  // Nothing was queued as far as we know, and its key makes a retry safe. One
  // that failed after that is in Approvals.
  const isRefused = reply.messageId === null && status === "FAILED";

  useEffect(() => {
    if (isSent) onSent(reply.id);
  }, [isSent, reply.id, onSent]);

  return (
    <MessageBubbleFrame
      fromMe
      sentAt={reply.sentAt}
      status={status}
      isGroup={isGroup}
      dataCy="pending-reply"
      footer={
        <>
          {NEEDS_ATTENTION.has(status) && !isRefused && (
            // The mark already has this name for screen readers.
            <Text
              aria-hidden="true"
              textStyle="caption"
              fontWeight="600"
              color="text.secondary"
            >
              {tSandbox(`status.${status}`)}
            </Text>
          )}
          {reason && (
            <Text textStyle="caption" color="text.muted">
              {tSandbox(`failure.${reason}`, { defaultValue: reason })}
            </Text>
          )}
          {isRefused && (
            <Flex align="center" justify="space-between" gap={3}>
              <Text textStyle="caption" color="status.error.fg">
                {t("reply.notSent")}
              </Text>
              <Button
                size="xs"
                variant="outline"
                onClick={() => onRetry(reply)}
              >
                {t("reply.retry")}
              </Button>
            </Flex>
          )}
        </>
      }
    >
      <MessageText text={reply.text} />
    </MessageBubbleFrame>
  );
}
