import { memo } from "react";
import { chakra, Icon } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  FiAlertCircle,
  FiCheck,
  FiCheckCheck,
  FiClock,
} from "@/shared/components/icons";
import type { IconType } from "@/shared/components/icons";
import type { MessageStatus } from "@/modules/messaging/domain/entities/Message";

/** The marks WhatsApp uses, so nobody has to learn new ones. */
const MARKS: Record<MessageStatus, { icon: IconType; color: string }> = {
  HELD: { icon: FiClock, color: "status.warning.fg" },
  PENDING: { icon: FiClock, color: "text.muted" },
  SENDING: { icon: FiClock, color: "text.muted" },
  SERVER_ACK: { icon: FiCheck, color: "text.muted" },
  DELIVERY_ACK: { icon: FiCheckCheck, color: "text.muted" },
  READ: { icon: FiCheckCheck, color: "status.info.fg" },
  PLAYED: { icon: FiCheckCheck, color: "status.info.fg" },
  UNCERTAIN: { icon: FiAlertCircle, color: "status.warning.fg" },
  FAILED: { icon: FiAlertCircle, color: "status.error.fg" },
};

interface MessageStatusIconProps {
  status: MessageStatus;
  /** In a group, one person is enough for "delivered" and "read". */
  isGroup?: boolean;
}

/** How far a message got: clock, one check, two checks, two blue checks. */
export const MessageStatusIcon = memo(function MessageStatusIcon({
  status,
  isGroup = false,
}: MessageStatusIconProps) {
  const { t } = useTranslation("sandbox");
  const { icon: Mark, color } = MARKS[status];
  const own = t(`status.${status}`);
  const label = isGroup
    ? t(`groupStatus.${status}`, { defaultValue: own })
    : own;

  return (
    <chakra.span role="img" aria-label={label} title={label} lineHeight="0">
      <Icon boxSize={3.5} color={color} aria-hidden="true">
        <Mark />
      </Icon>
    </chakra.span>
  );
});
