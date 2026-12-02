import { useParams } from "react-router-dom";
import { DetailPageGuard } from "@/shared/components/ui/DetailPageGuard";
import { InstagramDeviceDetail } from "@/modules/devices/presentation/components/InstagramDeviceDetail";
import { OfficialDeviceDetail } from "@/modules/devices/presentation/components/OfficialDeviceDetail";
import { WhatsAppDeviceDetail } from "@/modules/devices/presentation/components/WhatsAppDeviceDetail";
import { useDeviceDetail } from "@/modules/devices/presentation/hooks/useDevices";
import type { Device } from "@/modules/devices/domain/entities/Device";

/** One device. Each type has its own screen. */
export function DeviceDetailPage() {
  const { id = "" } = useParams();
  const { data: device, isLoading, error } = useDeviceDetail(id);

  return (
    <DetailPageGuard
      isLoading={isLoading}
      error={error}
      entity={device}
      skeletonVariant="two-column"
    >
      {device && <DeviceDetail device={device} />}
    </DetailPageGuard>
  );
}

function DeviceDetail({ device }: { device: Device }) {
  switch (device.type) {
    case "WHATSAPP_OFFICIAL":
      return <OfficialDeviceDetail device={device} />;
    case "INSTAGRAM":
      return <InstagramDeviceDetail device={device} />;
    case "WHATSAPP":
      return <WhatsAppDeviceDetail device={device} />;
  }
}
