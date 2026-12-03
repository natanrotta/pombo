import { memo } from "react";
import { Box, Flex } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { StatusBadge } from "@/shared/components/ui/StatusBadge";
import type { Device } from "@/modules/devices/domain/entities/Device";

// Online is green, offline is red, and what is still happening is blue. The
// warning tone is for a pairing that is fine but waits for a person.
const STATUS_TONE: Record<
  Device["status"],
  "success" | "warning" | "error" | "info" | "neutral"
> = {
  CONNECTED: "success",
  CONNECTING: "info",
  QR_PENDING: "info",
  DISCONNECTED: "error",
  LOGGED_OUT: "error",
  REPLACED: "error",
  TEMP_BANNED: "error",
  BANNED: "error",
  CLIENT_OUTDATED: "warning",
  NEEDS_OPERATOR: "warning",
  PENDING_WEBHOOK: "info",
  ACTIVE: "success",
  CREDENTIALS_INVALID: "error",
  BLOCKED: "error",
};

/** These are transient: the dot blinks while they last. */
const PENDING_STATUSES = new Set<Device["status"]>([
  "CONNECTING",
  "QR_PENDING",
  "PENDING_WEBHOOK",
]);

/** It works: the dot breathes a ring while it lasts. */
const LIVE_STATUSES = new Set<Device["status"]>(["CONNECTED", "ACTIVE"]);

interface DeviceStatusBadgeProps {
  status: Device["status"];
  /** A status of the history: nothing is happening now, so nothing moves. */
  isPast?: boolean;
}

export const DeviceStatusBadge = memo(function DeviceStatusBadge({
  status,
  isPast = false,
}: DeviceStatusBadgeProps) {
  const { t } = useTranslation("devices");
  return (
    <StatusBadge
      status={STATUS_TONE[status]}
      isPending={!isPast && PENDING_STATUSES.has(status)}
      isLive={!isPast && LIVE_STATUSES.has(status)}
      label={t(`status.${status}`)}
    />
  );
});

/** The state as plain text after a name ("● Conectado"): the dot in the
 *  tone's color, the word in gray. The pill is for tables and history. */
export const DeviceStatusLabel = memo(function DeviceStatusLabel({
  status,
}: Pick<DeviceStatusBadgeProps, "status">) {
  const { t } = useTranslation("devices");
  const tone = STATUS_TONE[status];
  return (
    <Flex
      as="span"
      align="center"
      gap="1.5"
      flexShrink={0}
      fontSize="sm"
      color="text.secondary"
      whiteSpace="nowrap"
      data-cy="device-status-label"
      data-tone={tone}
    >
      <Box
        as="span"
        aria-hidden
        boxSize="6px"
        borderRadius="full"
        bg={`status.${tone}.fg`}
        animation={
          PENDING_STATUSES.has(status)
            ? "statusBlink 1.8s ease-in-out infinite"
            : undefined
        }
      />
      {t(`status.${status}`)}
    </Flex>
  );
});
