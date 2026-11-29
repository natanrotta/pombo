import { Stack } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { Notice } from "@/shared/components/ui/Notice";
import { formatDateTime } from "@/shared/utils/date";
import { deviceAlerts } from "@/modules/devices/presentation/utils/deviceAlerts";
import type { Device } from "@/modules/devices/domain/entities/Device";

interface DeviceAlertsProps {
  device: Device;
}

/** What needs attention and what to do about it. Nothing when all is well. */
export function DeviceAlerts({ device }: DeviceAlertsProps) {
  const { t } = useTranslation("devices");
  // The device is polled, so each render has a recent clock.
  const alerts = deviceAlerts(device, Date.now());
  if (alerts.length === 0) return null;

  return (
    <Stack gap={2}>
      {alerts.map(({ key, tone, at }) => {
        const date = at ? formatDateTime(at) : "—";
        return (
          <Notice
            key={key}
            tone={tone}
            title={t(`alerts.${key}.title`, { date })}
          >
            {t(`alerts.${key}.description`, { date })}
          </Notice>
        );
      })}
    </Stack>
  );
}
