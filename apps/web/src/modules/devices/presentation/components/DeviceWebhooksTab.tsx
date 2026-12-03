import { Stack } from "@chakra-ui/react";
import { FailedWebhooksPanel } from "@/modules/devices/presentation/components/FailedWebhooksPanel";
import { WaitingChatsPanel } from "@/modules/devices/presentation/components/WaitingChatsPanel";
import { WebhookUrlsPanel } from "@/modules/devices/presentation/components/WebhookUrlsPanel";
import type { Device } from "@/modules/devices/domain/entities/Device";

interface DeviceWebhooksTabProps {
  device: Device;
}

/** The Webhooks tab: what failed first, then the URLs and the waiting notice. */
export function DeviceWebhooksTab({ device }: DeviceWebhooksTabProps) {
  return (
    <Stack gap="4">
      <FailedWebhooksPanel deviceId={device.id} />
      <WebhookUrlsPanel device={device} />
      <WaitingChatsPanel device={device} />
    </Stack>
  );
}
