import { memo } from "react";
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
