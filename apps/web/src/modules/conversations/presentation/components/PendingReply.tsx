import { useEffect } from "react";
import { Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { MessageStatusBadge, useMessageStatus } from "@/modules/messaging";
import type { MessageStatus } from "@/modules/messaging";

/** WhatsApp has it, so the conversation has it too. */
const SENT = new Set<MessageStatus>(["SERVER_ACK", "DELIVERY_ACK", "READ"]);
const WAITING = new Set<MessageStatus>(["PENDING", "SENDING"]);

export interface Reply {
  messageId: string;
  status: MessageStatus;
  text: string;
}

interface PendingReplyProps {
  reply: Reply;
  onSent: (messageId: string) => void;
}

/** A reply on its way. It stays on screen if it fails. */
export function PendingReply({ reply, onSent }: PendingReplyProps) {
  const { t } = useTranslation("sandbox");
  const { data } = useMessageStatus(reply.messageId, true);
  const status = data?.status ?? reply.status;
  const reason = data?.failureReason;
  const isSent = SENT.has(status);

  useEffect(() => {
    if (isSent) onSent(reply.messageId);
  }, [isSent, reply.messageId, onSent]);

  return (
    <Flex
      as="li"
      direction="column"
      align="flex-end"
      gap={1.5}
      alignSelf="flex-end"
      maxW={{ base: "88%", md: "72%" }}
      px={3}
      py={2}
      bg="bg.muted"
      borderWidth="1px"
      borderStyle="dashed"
      borderColor="border.default"
      borderRadius="lg"
      data-cy="pending-reply"
    >
      <Text
        fontSize="sm"
        color="text.primary"
        whiteSpace="pre-wrap"
        wordBreak="break-word"
      >
        {reply.text}
      </Text>
      <MessageStatusBadge status={status} isPending={WAITING.has(status)} />
      {reason && (
        <Text textStyle="caption" color="text.muted">
          {t(`failure.${reason}`, { defaultValue: reason })}
        </Text>
      )}
    </Flex>
  );
}
