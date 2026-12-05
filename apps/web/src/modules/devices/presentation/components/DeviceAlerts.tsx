import { Stack } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { Notice } from "@/shared/components/ui/Notice";
import { formatDateTime } from "@/shared/utils/date";
import { accountErrorText } from "@/modules/official";
import { ReconnectButton } from "@/modules/devices/presentation/components/ReconnectButton";
import {
  deviceAlerts,
  type DeviceAlert,
} from "@/modules/devices/presentation/utils/deviceAlerts";
import type { Device } from "@/modules/devices/domain/entities/Device";

/** The alerts that a new login with Facebook fixes. */
const RECONNECT_FIXES: ReadonlySet<DeviceAlert["key"]> = new Set([
  "CREDENTIALS_INVALID",
  "instagramCredentials",
  "tokenExpiring",
]);

interface DeviceAlertsProps {
  device: Device;
}

/** What needs attention and what to do about it. Nothing when all is well. */
export function DeviceAlerts({ device }: DeviceAlertsProps) {
  const { t } = useTranslation("devices");
  const { t: tOfficial } = useTranslation("official");
  // The device is polled, so each render has a recent clock.
  const alerts = deviceAlerts(device, Date.now());
  if (alerts.length === 0) return null;

  return (
    <Stack gap={2}>
      {alerts.map(({ key, tone, at, reason = null }) => {
        const date = at ? formatDateTime(at) : "—";
        return (
          <Notice
            key={key}
            tone={tone}
            title={t(`alerts.${key}.title`, { date })}
            action={
              device.type !== "WHATSAPP" && RECONNECT_FIXES.has(key) ? (
                <ReconnectButton device={device} />
              ) : undefined
            }
          >
            {[
              accountErrorText(reason, tOfficial),
              t(`alerts.${key}.description`, { date }),
            ]
              .filter(Boolean)
              .join(" ")}
          </Notice>
        );
      })}
    </Stack>
  );
}
