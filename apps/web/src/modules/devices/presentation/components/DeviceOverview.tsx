import { Stack } from "@chakra-ui/react";
import { Panel } from "@/shared/components/ui/Panel";
import { DeviceAlerts } from "@/modules/devices/presentation/components/DeviceAlerts";
import { DeviceConnectionLogSection } from "@/modules/devices/presentation/components/DeviceConnectionLogSection";
import { DeviceConnectionPanel } from "@/modules/devices/presentation/components/DeviceConnectionPanel";
import { DeviceCredentialsPanel } from "@/modules/devices/presentation/components/DeviceCredentialsPanel";
import { DeviceInfoPanel } from "@/modules/devices/presentation/components/DeviceInfoPanel";
import { InstagramSetupChecklist } from "@/modules/devices/presentation/components/InstagramSetupChecklist";
import { OfficialSetupChecklist } from "@/modules/devices/presentation/components/OfficialSetupChecklist";
import type { Device } from "@/modules/devices/domain/entities/Device";

interface DeviceOverviewProps {
  device: Device;
}

/**
 * Visão geral: what needs attention, the name and the data, the connection,
 * and, on Meta's devices, what is left to set up and the credentials. A
 * WhatsApp number also keeps the history of its connection.
 */
export function DeviceOverview({ device }: DeviceOverviewProps) {
  return (
    <Stack gap="4">
      <DeviceAlerts device={device} />
      <DeviceInfoPanel device={device} />
      <DeviceConnectionPanel device={device} />
      {device.type !== "WHATSAPP" && device.status === "PENDING_WEBHOOK" ? (
        <Panel p="4">
          {device.type === "INSTAGRAM" ? (
            <InstagramSetupChecklist />
          ) : (
            <OfficialSetupChecklist />
          )}
        </Panel>
      ) : null}
      {device.type === "WHATSAPP" ? (
        <DeviceConnectionLogSection deviceId={device.id} />
      ) : (
        <DeviceCredentialsPanel device={device} />
      )}
    </Stack>
  );
}
