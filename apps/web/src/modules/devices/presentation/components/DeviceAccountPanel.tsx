import { useTranslation } from "react-i18next";
import { Panel } from "@/shared/components/ui/Panel";
import { DeviceDetailRows } from "@/modules/devices/presentation/components/DeviceDetailRows";
import { deviceInfo } from "@/modules/devices/presentation/utils/deviceInfo";
import type { Device } from "@/modules/devices/domain/entities/Device";

interface DeviceAccountPanelProps {
  device: Device;
}

/** The account behind the device, read-only: the WhatsApp session, the
 *  WhatsApp Business account, or the Instagram account, with a copy button on
 *  the IDs people paste elsewhere. */
export function DeviceAccountPanel({ device }: DeviceAccountPanelProps) {
  const { t } = useTranslation("devices");
  const rows = deviceInfo(device, t).filter((item) => item.group === "account");
  if (rows.length === 0) return null;
  return (
    <Panel title={t(`detail.account.${device.type}`)} data-cy="device-account">
      <DeviceDetailRows rows={rows} />
    </Panel>
  );
}
