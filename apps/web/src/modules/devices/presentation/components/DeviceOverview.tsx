import { Grid, Stack } from "@chakra-ui/react";
import { Panel } from "@/shared/components/ui/Panel";
import { DeviceAccountPanel } from "@/modules/devices/presentation/components/DeviceAccountPanel";
import { DeviceAlerts } from "@/modules/devices/presentation/components/DeviceAlerts";
import { DeviceConnectionLogSection } from "@/modules/devices/presentation/components/DeviceConnectionLogSection";
import {
  DeviceConnectionPanel,
  DeviceDangerZone,
} from "@/modules/devices/presentation/components/DeviceConnectionPanel";
import { DeviceCredentialsPanel } from "@/modules/devices/presentation/components/DeviceCredentialsPanel";
import { DeviceInfoPanel } from "@/modules/devices/presentation/components/DeviceInfoPanel";
import { InstagramSetupChecklist } from "@/modules/devices/presentation/components/InstagramSetupChecklist";
import { OfficialSetupChecklist } from "@/modules/devices/presentation/components/OfficialSetupChecklist";
import type { Device } from "@/modules/devices/domain/entities/Device";

interface DeviceOverviewProps {
  device: Device;
}

/**
 * Visão geral, in two columns. On the left, who the device is and the account
 * behind it, what is left to set up and the credentials (Meta), or the
 * history of the connection (WhatsApp). On the right, the session and the
 * danger zone. What needs attention comes first, across both.
 */
export function DeviceOverview({ device }: DeviceOverviewProps) {
  return (
    <Stack gap="4">
      <DeviceAlerts device={device} />
      <Grid
        templateColumns={{ base: "1fr", lg: "minmax(0, 1fr) 360px" }}
        gap="4"
        alignItems="start"
      >
        <Stack gap="4" minW={0}>
          <DeviceInfoPanel device={device} />
          <DeviceAccountPanel device={device} />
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
        <Stack gap="4" minW={0}>
          <DeviceConnectionPanel device={device} />
          <DeviceDangerZone device={device} />
        </Stack>
      </Grid>
    </Stack>
  );
}
