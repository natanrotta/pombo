import { memo } from "react";
import { useTranslation } from "react-i18next";
import { StatusBadge } from "@/shared/components/ui/StatusBadge";
import type { MessageStatus } from "@/modules/messaging/domain/entities/Message";

const STATUS_TONE: Record<
  MessageStatus,
  "neutral" | "info" | "success" | "warning" | "error"
> = {
  HELD: "warning",
  PENDING: "neutral",
  SENDING: "info",
  UNCERTAIN: "warning",
  SERVER_ACK: "info",
  DELIVERY_ACK: "info",
  READ: "success",
  PLAYED: "success",
  FAILED: "error",
};

interface MessageStatusBadgeProps {
  status: MessageStatus;
  isPending?: boolean;
}

export const MessageStatusBadge = memo(function MessageStatusBadge({
  status,
  isPending,
}: MessageStatusBadgeProps) {
  const { t } = useTranslation("sandbox");
  return (
    <StatusBadge
      status={STATUS_TONE[status]}
      label={t(`status.${status}`)}
      isPending={isPending}
    />
  );
});
