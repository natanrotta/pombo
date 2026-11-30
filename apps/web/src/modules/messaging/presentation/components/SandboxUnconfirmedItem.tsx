import { memo } from "react";
import { Button, Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { formatFullPhone } from "@/shared/utils/phone";
import { MessageStatusBadge } from "@/modules/messaging/presentation/components/MessageStatusBadge";
import { SandboxQueueRow } from "@/modules/messaging/presentation/components/SandboxQueueRow";
import {
  rowKey,
  type UnconfirmedSend,
} from "@/modules/messaging/presentation/utils/sandboxRows";

interface SandboxUnconfirmedItemProps {
  send: UnconfirmedSend;
  index: number;
  total: number;
  isDisabled: boolean;
  onCheck: (send: UnconfirmedSend) => void;
  /** Asks before it is taken away. */
  onDismiss: (key: string) => void;
}

/** A send that was not accepted, as far as we know. It has no message id, so it shows what it was. */
export const SandboxUnconfirmedItem = memo(function SandboxUnconfirmedItem({
  send,
  index,
  total,
  isDisabled,
  onCheck,
  onDismiss,
}: SandboxUnconfirmedItemProps) {
  const { t } = useTranslation("sandbox");
  // The inbox says the same about its replies.
  const { t: tChat } = useTranslation("conversations");
  const { to, message } = send.request.input;

  return (
    <SandboxQueueRow
      index={index}
      total={total}
      title={`${t(`type.${message.type}`)} · ${formatFullPhone(to.phone ?? "")}`}
      status={
        <MessageStatusBadge
          status={send.phase === "refused" ? "FAILED" : "UNCERTAIN"}
        />
      }
    >
      {send.phase === "refused" ? (
        <Text textStyle="caption" color="status.error.fg">
          {tChat("reply.notSent")}
        </Text>
      ) : (
        <>
          <Text textStyle="caption" color="text.muted">
            {tChat("reply.unknown")}
          </Text>
          <Flex gap={2} wrap="wrap" mt={1}>
            <Button
              variant="outline"
              size="xs"
              disabled={isDisabled}
              onClick={() => onCheck(send)}
            >
              {tChat("reply.check")}
            </Button>
            <Button
              variant="ghost"
              size="xs"
              disabled={isDisabled}
              onClick={() => onDismiss(rowKey(send))}
            >
              {tChat("reply.discard")}
            </Button>
          </Flex>
        </>
      )}
    </SandboxQueueRow>
  );
});
